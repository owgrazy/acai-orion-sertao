begin;

-- General commercial configurations are additive. The legacy
-- store_commercial_settings tables remain available for old Sertão links and
-- are used as the default configuration until an explicit profile is chosen.
create table if not exists public.commercial_configurations (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  slug text not null,
  name text not null check (length(trim(name)) between 1 and 80),
  description text,
  product_group text not null default 'catalog' check (length(trim(product_group)) between 1 and 80),
  enabled boolean not null default false,
  price_per_kg numeric(12,2) not null default 0 check (price_per_kg > 0),
  custom_min_cents integer not null default 500 check (custom_min_cents > 0),
  custom_max_cents integer check (custom_max_cents is null or custom_max_cents >= custom_min_cents),
  extra_price_cents integer not null default 200 check (extra_price_cents >= 0),
  show_weight_estimate boolean not null default false,
  tier_mode text not null default 'manual' check (tier_mode in ('manual', 'automatic')),
  guidance_text text,
  sort_order integer not null default 0,
  selection_rules jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  unique (store_id, slug)
);

create table if not exists public.commercial_configuration_tiers (
  id uuid primary key default gen_random_uuid(),
  configuration_id uuid not null references public.commercial_configurations(id) on delete cascade,
  threshold_cents integer not null check (threshold_cents > 0),
  included_extras integer not null check (included_extras >= 0),
  linked_product_id uuid references public.products(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (configuration_id, threshold_cents)
);

create table if not exists public.commercial_selection_groups (
  id uuid primary key default gen_random_uuid(),
  configuration_id uuid not null references public.commercial_configurations(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  description text,
  required boolean not null default false,
  min_choices integer not null default 0 check (min_choices >= 0),
  max_choices integer not null default 1 check (max_choices >= min_choices),
  allow_repeat boolean not null default false,
  extra_price_cents integer not null default 0 check (extra_price_cents >= 0),
  enabled boolean not null default true,
  sort_order integer not null default 0,
  unique (configuration_id, name)
);

create table if not exists public.commercial_selection_options (
  id uuid primary key default gen_random_uuid(),
  group_id uuid not null references public.commercial_selection_groups(id) on delete cascade,
  product_id uuid not null references public.products(id) on delete cascade,
  sort_order integer not null default 0,
  unique (group_id, product_id)
);

alter table public.products add column if not exists commercial_config_id uuid;
alter table public.orders add column if not exists commercial_config_snapshot jsonb;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_commercial_config_id_fkey') then
    alter table public.products add constraint products_commercial_config_id_fkey
      foreign key (commercial_config_id) references public.commercial_configurations(id) not valid;
  end if;
end
$$;

create index if not exists commercial_configurations_store_idx
  on public.commercial_configurations(store_id, enabled, sort_order);
create index if not exists commercial_tiers_config_idx
  on public.commercial_configuration_tiers(configuration_id, threshold_cents);
create index if not exists commercial_groups_config_idx
  on public.commercial_selection_groups(configuration_id, enabled, sort_order);

create or replace function public.validate_commercial_tier_link()
returns trigger language plpgsql security definer set search_path = '' as $$
declare
  v_store_id uuid;
  v_type text;
  v_available boolean;
begin
  if new.linked_product_id is null then return new; end if;
  select c.store_id into v_store_id
    from public.commercial_configurations c where c.id = new.configuration_id;
  select p.store_id, p.type, p.is_available into v_store_id, v_type, v_available
    from public.products p where p.id = new.linked_product_id;
  if not found or v_type <> 'size' then
    raise exception 'commercial tier product must be an existing size' using errcode = '22023';
  end if;
  if v_store_id is distinct from (select c.store_id from public.commercial_configurations c where c.id = new.configuration_id) then
    raise exception 'commercial tier product belongs to another store' using errcode = '22023';
  end if;
  return new;
end;
$$;
drop trigger if exists commercial_tier_link_guard on public.commercial_configuration_tiers;
create trigger commercial_tier_link_guard
before insert or update on public.commercial_configuration_tiers
for each row execute function public.validate_commercial_tier_link();

create or replace function public.sync_general_commercial_tier()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update public.commercial_configuration_tiers set linked_product_id = null where linked_product_id = old.id;
    return old;
  end if;
  update public.commercial_configuration_tiers t
    set threshold_cents = round(coalesce(new.price, 0) * 100)::integer,
        included_extras = greatest(coalesce(new.extras_limit, 0), 0)
  where t.linked_product_id = new.id and new.type = 'size' and new.price is not null;
  return new;
end;
$$;
drop trigger if exists products_sync_general_commercial_tier on public.products;
create trigger products_sync_general_commercial_tier
after insert or update of price, extras_limit, type or delete on public.products
for each row execute function public.sync_general_commercial_tier();

-- The personal address book is account-wide. store_id remains as the store
-- used when an address was saved, while the business rules count by profile.
create index if not exists saved_addresses_profile_idx on public.saved_addresses(profile_id, created_at);
create or replace function public.enforce_saved_address_limits()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.saved_addresses where profile_id = new.profile_id and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)) >= 3 then
    raise exception 'maximum saved addresses reached' using errcode = '22023';
  end if;
  if new.is_default then
    update public.saved_addresses set is_default = false where profile_id = new.profile_id and id <> new.id;
  end if;
  return new;
end;
$$;

alter table public.commercial_configurations enable row level security;
drop policy if exists commercial_config_public_read on public.commercial_configurations;
drop policy if exists commercial_config_admin_write on public.commercial_configurations;
create policy commercial_config_public_read on public.commercial_configurations
  for select to anon, authenticated
  using (enabled and exists (select 1 from public.stores s where s.id = store_id and s.is_active and s.public_ordering_enabled));
create policy commercial_config_admin_write on public.commercial_configurations
  for all to authenticated
  using ((select public.is_admin_for_store(store_id)))
  with check ((select public.is_admin_for_store(store_id)));
grant select on public.commercial_configurations to anon, authenticated;
grant insert, update, delete on public.commercial_configurations to authenticated;

alter table public.commercial_configuration_tiers enable row level security;
drop policy if exists commercial_tier_public_read on public.commercial_configuration_tiers;
drop policy if exists commercial_tier_admin_write on public.commercial_configuration_tiers;
create policy commercial_tier_public_read on public.commercial_configuration_tiers
  for select to anon, authenticated using (exists (select 1 from public.commercial_configurations c where c.id = configuration_id and c.enabled));
create policy commercial_tier_admin_write on public.commercial_configuration_tiers
  for all to authenticated
  using (exists (select 1 from public.commercial_configurations c where c.id = configuration_id and (select public.is_admin_for_store(c.store_id))))
  with check (exists (select 1 from public.commercial_configurations c where c.id = configuration_id and (select public.is_admin_for_store(c.store_id))));
grant select on public.commercial_configuration_tiers to anon, authenticated;
grant insert, update, delete on public.commercial_configuration_tiers to authenticated;

alter table public.commercial_selection_groups enable row level security;
alter table public.commercial_selection_options enable row level security;
drop policy if exists commercial_group_public_read on public.commercial_selection_groups;
drop policy if exists commercial_group_admin_write on public.commercial_selection_groups;
create policy commercial_group_public_read on public.commercial_selection_groups for select to anon, authenticated using (exists (select 1 from public.commercial_configurations c where c.id = configuration_id and c.enabled));
create policy commercial_group_admin_write on public.commercial_selection_groups for all to authenticated using (exists (select 1 from public.commercial_configurations c where c.id = configuration_id and (select public.is_admin_for_store(c.store_id)))) with check (exists (select 1 from public.commercial_configurations c where c.id = configuration_id and (select public.is_admin_for_store(c.store_id))));
drop policy if exists commercial_option_public_read on public.commercial_selection_options;
drop policy if exists commercial_option_admin_write on public.commercial_selection_options;
create policy commercial_option_public_read on public.commercial_selection_options for select to anon, authenticated using (exists (select 1 from public.commercial_selection_groups g join public.commercial_configurations c on c.id = g.configuration_id where g.id = group_id and c.enabled));
create policy commercial_option_admin_write on public.commercial_selection_options for all to authenticated using (exists (select 1 from public.commercial_selection_groups g join public.commercial_configurations c on c.id = g.configuration_id where g.id = group_id and (select public.is_admin_for_store(c.store_id)))) with check (exists (select 1 from public.commercial_selection_groups g join public.commercial_configurations c on c.id = g.configuration_id where g.id = group_id and (select public.is_admin_for_store(c.store_id))));
grant select on public.commercial_selection_groups, public.commercial_selection_options to anon, authenticated;
grant insert, update, delete on public.commercial_selection_groups, public.commercial_selection_options to authenticated;

create or replace function public.get_store_commercial_configurations(p_slug text)
returns table(id uuid, store_id uuid, slug text, name text, description text, product_group text, enabled boolean, price_per_kg numeric, custom_min_cents integer, custom_max_cents integer, extra_price_cents integer, show_weight_estimate boolean, tier_mode text, guidance_text text, sort_order integer, selection_rules jsonb, tiers jsonb, groups jsonb)
language sql stable security definer set search_path = '' as $$
  select c.id, c.store_id, c.slug, c.name, c.description, c.product_group, c.enabled, c.price_per_kg, c.custom_min_cents, c.custom_max_cents, c.extra_price_cents, c.show_weight_estimate, c.tier_mode, c.guidance_text, c.sort_order, c.selection_rules,
    coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'threshold_cents', t.threshold_cents, 'included_extras', t.included_extras, 'linked_product_id', t.linked_product_id) order by t.threshold_cents) from public.commercial_configuration_tiers t where t.configuration_id = c.id), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'description', g.description, 'required', g.required, 'min_choices', g.min_choices, 'max_choices', g.max_choices, 'allow_repeat', g.allow_repeat, 'extra_price_cents', g.extra_price_cents, 'sort_order', g.sort_order) order by g.sort_order, g.name) from public.commercial_selection_groups g where g.configuration_id = c.id and g.enabled), '[]'::jsonb)
  from public.commercial_configurations c join public.stores s on s.id = c.store_id
  where s.slug = lower(trim(p_slug)) and s.is_active and s.public_ordering_enabled and c.enabled
  order by c.sort_order, c.name;
$$;
revoke all on function public.get_store_commercial_configurations(text) from public;
grant execute on function public.get_store_commercial_configurations(text) to anon, authenticated;

commit;
