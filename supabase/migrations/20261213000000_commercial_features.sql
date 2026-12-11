begin;

create table if not exists public.store_commercial_settings (
  store_id uuid primary key references public.stores(id) on delete cascade,
  price_per_kg numeric(12,2) not null default 0 check (price_per_kg > 0),
  custom_enabled boolean not null default false,
  custom_min_cents integer not null default 500 check (custom_min_cents > 0),
  custom_max_cents integer check (custom_max_cents is null or custom_max_cents >= custom_min_cents),
  extra_price_cents integer not null default 200 check (extra_price_cents >= 0),
  show_weight_estimate boolean not null default false,
  tier_mode text not null default 'manual' check (tier_mode in ('manual','automatic')),
  guidance_text text,
  updated_at timestamptz not null default now()
);

create table if not exists public.store_custom_tiers (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  threshold_cents integer not null check (threshold_cents > 0),
  included_extras integer not null check (included_extras >= 0),
  linked_product_id uuid references public.products(id) on delete set null,
  created_at timestamptz not null default now(),
  unique (store_id, threshold_cents)
);

create table if not exists public.saved_addresses (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid not null references public.profiles(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  label text not null check (length(trim(label)) between 1 and 40),
  street text not null check (length(trim(street)) between 1 and 160),
  number text not null check (length(trim(number)) between 1 and 30),
  neighborhood text not null check (length(trim(neighborhood)) between 1 and 120),
  complement text,
  reference text,
  is_default boolean not null default false,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create index if not exists store_custom_tiers_store_idx on public.store_custom_tiers(store_id, threshold_cents);
create index if not exists saved_addresses_owner_store_idx on public.saved_addresses(profile_id, store_id, created_at);

alter table public.orders add column if not exists commercial_snapshot jsonb;
alter table public.orders add column if not exists address_snapshot jsonb;
alter table public.orders add column if not exists custom_value_cents integer;
alter table public.orders add column if not exists estimated_weight_grams integer;

create or replace function public.sync_custom_tier_from_product()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'DELETE' then
    update public.store_custom_tiers set linked_product_id = null where linked_product_id = old.id;
    return old;
  end if;
  update public.store_custom_tiers
  set threshold_cents = round(coalesce(new.price, 0) * 100)::integer,
      included_extras = greatest(coalesce(new.extras_limit, 0), 0)
  where linked_product_id = new.id and new.type = 'size' and new.price is not null;
  return new;
end;
$$;
drop trigger if exists products_sync_custom_tier on public.products;
create trigger products_sync_custom_tier after insert or update of price, extras_limit, type or delete on public.products for each row execute function public.sync_custom_tier_from_product();

create or replace function public.set_order_address_snapshot()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.fulfillment = 'delivery' then
    new.address_snapshot := jsonb_build_object('bairro_name', new.bairro_name, 'address', new.address);
  else
    new.address_snapshot := null;
  end if;
  return new;
end;
$$;
drop trigger if exists orders_address_snapshot on public.orders;
create trigger orders_address_snapshot before insert or update of fulfillment, bairro_name, address on public.orders for each row execute function public.set_order_address_snapshot();

create or replace function public.enforce_saved_address_limits()
returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if (select count(*) from public.saved_addresses where profile_id = new.profile_id and store_id = new.store_id and id <> coalesce(new.id, '00000000-0000-0000-0000-000000000000'::uuid)) >= 3 then
    raise exception 'maximum saved addresses reached' using errcode = '22023';
  end if;
  if new.is_default then
    update public.saved_addresses set is_default = false where profile_id = new.profile_id and store_id = new.store_id and id <> new.id;
  end if;
  return new;
end;
$$;
drop trigger if exists saved_addresses_limits on public.saved_addresses;
create trigger saved_addresses_limits before insert or update on public.saved_addresses for each row execute function public.enforce_saved_address_limits();

alter table public.store_commercial_settings enable row level security;
drop policy if exists commercial_public_read on public.store_commercial_settings;
drop policy if exists commercial_admin_write on public.store_commercial_settings;
create policy commercial_public_read on public.store_commercial_settings for select to anon, authenticated using (exists (select 1 from public.stores s where s.id = store_id and s.is_active and s.public_ordering_enabled));
create policy commercial_admin_write on public.store_commercial_settings for all to authenticated using ((select public.is_admin_for_store(store_id))) with check ((select public.is_admin_for_store(store_id)));
grant select on public.store_commercial_settings to anon, authenticated;
grant insert, update, delete on public.store_commercial_settings to authenticated;

alter table public.store_custom_tiers enable row level security;
drop policy if exists tiers_public_read on public.store_custom_tiers;
drop policy if exists tiers_admin_write on public.store_custom_tiers;
create policy tiers_public_read on public.store_custom_tiers for select to anon, authenticated using (exists (select 1 from public.store_commercial_settings c join public.stores s on s.id = c.store_id where c.store_id = store_custom_tiers.store_id and c.custom_enabled and s.is_active and s.public_ordering_enabled));
create policy tiers_admin_write on public.store_custom_tiers for all to authenticated using ((select public.is_admin_for_store(store_id))) with check ((select public.is_admin_for_store(store_id)));
grant select on public.store_custom_tiers to anon, authenticated;
grant insert, update, delete on public.store_custom_tiers to authenticated;

alter table public.saved_addresses enable row level security;
drop policy if exists saved_addresses_owner_select on public.saved_addresses;
drop policy if exists saved_addresses_owner_write on public.saved_addresses;
create policy saved_addresses_owner_select on public.saved_addresses for select to authenticated using (profile_id = (select auth.uid()));
create policy saved_addresses_owner_write on public.saved_addresses for all to authenticated using (profile_id = (select auth.uid())) with check (profile_id = (select auth.uid()));
grant select, insert, update, delete on public.saved_addresses to authenticated;

create or replace function public.get_store_commercial_config(p_slug text)
returns table(store_id uuid, slug text, price_per_kg numeric, custom_enabled boolean, custom_min_cents integer, custom_max_cents integer, extra_price_cents integer, show_weight_estimate boolean, tier_mode text, guidance_text text, tiers jsonb)
language sql stable security definer set search_path = '' as $$
  select s.id, s.slug, coalesce(c.price_per_kg, 0), coalesce(c.custom_enabled, false), coalesce(c.custom_min_cents, 500), c.custom_max_cents, coalesce(c.extra_price_cents, 200), coalesce(c.show_weight_estimate, false), coalesce(c.tier_mode, 'manual'), c.guidance_text,
    coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'threshold_cents', t.threshold_cents, 'included_extras', t.included_extras, 'linked_product_id', t.linked_product_id) order by t.threshold_cents) from public.store_custom_tiers t where t.store_id = s.id), '[]'::jsonb)
  from public.stores s left join public.store_commercial_settings c on c.store_id = s.id
  where s.slug = lower(trim(p_slug)) and s.is_active and s.public_ordering_enabled;
$$;
revoke all on function public.get_store_commercial_config(text) from public;
grant execute on function public.get_store_commercial_config(text) to anon, authenticated;

create or replace function public.create_order_secure_commercial(p_store_id uuid, p_order jsonb, p_idempotency_key text default null)
returns table(id uuid, tracking_code text, order_code text, items jsonb, items_total numeric, delivery_fee numeric, total_final numeric)
language plpgsql security definer set search_path = '' as $$
declare
  v_item jsonb; v_base jsonb; v_order public.orders%rowtype; v_cfg public.store_commercial_settings%rowtype; v_tier public.store_custom_tiers%rowtype;
  v_id uuid; v_tracking text; v_order_code text; v_base_items jsonb; v_final_items jsonb := '[]'::jsonb;
  v_cents integer; v_extra_count integer; v_included integer; v_weight integer; v_items_total numeric := 0; v_delivery_fee numeric; v_total_final numeric; v_extras jsonb;
  v_proxy_items jsonb := '[]'::jsonb; v_mode text; v_config_id uuid; v_kind text; v_price_per_kg numeric; v_min integer; v_max integer; v_extra_price integer; v_custom_enabled boolean; v_guidance text; v_max_flavors integer := 3;
  v_tier_threshold integer; v_duplicate_count integer; v_index integer := 0; v_base_item jsonb; v_final_item jsonb; v_next_item jsonb;
begin
  if jsonb_array_length(coalesce(p_order->'items','[]'::jsonb)) < 1 then raise exception 'items required' using errcode = '22023'; end if;

  -- Convert custom items to validated server-side proxies so one atomic base
  -- order can contain conventional, custom and ready-to-drink items together.
  for v_item in select value from jsonb_array_elements(coalesce(p_order->'items','[]'::jsonb)) loop
    v_mode := coalesce(v_item->>'mode', '');
    if v_mode <> 'custom' then
      v_proxy_items := v_proxy_items || jsonb_build_array(v_item);
      continue;
    end if;
    v_cents := (v_item->>'custom_value_cents')::integer;
    v_config_id := nullif(v_item->>'commercial_config_id','')::uuid;
    v_kind := coalesce(v_item->>'custom_kind', 'acai');
    v_max_flavors := 3;
    if v_config_id is not null then
      select c.price_per_kg, c.custom_min_cents, c.custom_max_cents, c.extra_price_cents, c.enabled, c.guidance_text, greatest(coalesce((c.selection_rules->>'max_flavors')::integer, 3), 1)
        into v_price_per_kg, v_min, v_max, v_extra_price, v_custom_enabled, v_guidance, v_max_flavors
        from public.commercial_configurations c where c.id = v_config_id and c.store_id = p_store_id and c.enabled;
      if not found then raise exception 'commercial configuration not found' using errcode = '22023'; end if;
    else
      select s.price_per_kg, s.custom_min_cents, s.custom_max_cents, s.extra_price_cents, s.custom_enabled, s.guidance_text
        into v_price_per_kg, v_min, v_max, v_extra_price, v_custom_enabled, v_guidance
        from public.store_commercial_settings s where s.store_id = p_store_id;
      if not found then raise exception 'custom mode disabled' using errcode = '22023'; end if;
    end if;
    if not v_custom_enabled or v_cents < v_min or (v_max is not null and v_cents > v_max) then raise exception 'custom value outside limits' using errcode = '22023'; end if;
    if v_config_id is not null then
      select t.included_extras, t.threshold_cents into v_included, v_tier_threshold from public.commercial_configuration_tiers t where t.configuration_id = v_config_id and t.threshold_cents <= v_cents order by t.threshold_cents desc limit 1;
    else
      select t.included_extras, t.threshold_cents into v_included, v_tier_threshold from public.store_custom_tiers t where t.store_id = p_store_id and t.threshold_cents <= v_cents order by t.threshold_cents desc limit 1;
    end if;
    if not found then raise exception 'custom tiers incomplete' using errcode = '22023'; end if;
    v_extra_count := jsonb_array_length(coalesce(v_item->'extras_ids','[]'::jsonb));
    if v_extra_count > 30 then raise exception 'too many extras' using errcode = '22023'; end if;
    select count(*) into v_duplicate_count from public.products p where p.store_id = p_store_id and p.id in (select value::uuid from jsonb_array_elements_text(coalesce(v_item->'extras_ids','[]'::jsonb))) and p.type = 'extra' and p.is_available;
    if v_duplicate_count <> v_extra_count then raise exception 'invalid extras' using errcode = '22023'; end if;
    if v_price_per_kg <= 0 then raise exception 'invalid price per kg' using errcode = '22023'; end if;
    if v_kind = 'sorvete' then
      if jsonb_array_length(coalesce(v_item->'sorvete_ids','[]'::jsonb)) < 1 or jsonb_array_length(coalesce(v_item->'sorvete_ids','[]'::jsonb)) > v_max_flavors then raise exception 'invalid flavor count' using errcode = '22023'; end if;
      v_proxy_items := v_proxy_items || jsonb_build_array(jsonb_build_object('mode','sorvete','size_id',(select p.id from public.products p where p.store_id = p_store_id and p.type = 'size' and p.is_available order by p.extras_limit desc nulls last limit 1),'sorvete_ids',coalesce(v_item->'sorvete_ids','[]'::jsonb),'extras_ids',coalesce(v_item->'extras_ids','[]'::jsonb)));
    else
      v_proxy_items := v_proxy_items || jsonb_build_array(jsonb_build_object('mode','acai','size_id',(select p.id from public.products p where p.store_id = p_store_id and p.type = 'size' and p.is_available order by p.extras_limit desc nulls last limit 1),'acai_type_id',(select p.id from public.products p where p.store_id = p_store_id and p.type = 'acai_type' and p.is_available limit 1),'sorvete_ids','[]'::jsonb,'extras_ids',coalesce(v_item->'extras_ids','[]'::jsonb)));
    end if;
  end loop;

  -- Keep the original commercial payload in the idempotency fingerprint even
  -- though custom items are converted to validated proxies internally.
  v_base := p_order || jsonb_build_object('items', v_proxy_items, '_commercial_fingerprint', md5(coalesce(p_order, '{}'::jsonb)::text));
  select r.id, r.tracking_code, r.order_code, r.items, r.items_total, r.delivery_fee, r.total_final into v_id, v_tracking, v_order_code, v_base_items, v_items_total, v_delivery_fee, v_total_final from public.create_order_secure_for_store(p_store_id, v_base, p_idempotency_key) r;

  v_items_total := 0; v_index := 0;
  for v_item in select value from jsonb_array_elements(coalesce(p_order->'items','[]'::jsonb)) loop
    v_index := v_index + 1;
    v_base_item := v_base_items->(v_index - 1);
    if v_item->>'mode' <> 'custom' then
      v_final_item := v_base_item;
      select s.extra_price_cents into v_extra_price from public.store_commercial_settings s where s.store_id = p_store_id;
      if v_extra_price is not null and v_base_item ? 'paidExtrasUnitPrice' then
        v_final_item := jsonb_set(v_final_item, '{paidExtrasUnitPrice}', to_jsonb(v_extra_price / 100.0));
      end if;
      v_items_total := v_items_total + coalesce((v_base_item->>'price')::numeric, 0) + coalesce((v_base_item->>'paidExtrasCount')::numeric, 0) * coalesce(v_extra_price / 100.0, (v_base_item->>'paidExtrasUnitPrice')::numeric, 0);
    else
      v_cents := (v_item->>'custom_value_cents')::integer;
      v_config_id := nullif(v_item->>'commercial_config_id','')::uuid;
      if v_config_id is not null then
        select c.price_per_kg, c.extra_price_cents into v_price_per_kg, v_extra_price from public.commercial_configurations c where c.id = v_config_id and c.store_id = p_store_id and c.enabled;
        select t.included_extras into v_included from public.commercial_configuration_tiers t where t.configuration_id = v_config_id and t.threshold_cents <= v_cents order by t.threshold_cents desc limit 1;
      else
        select s.price_per_kg, s.extra_price_cents into v_price_per_kg, v_extra_price from public.store_commercial_settings s where s.store_id = p_store_id;
        select t.included_extras into v_included from public.store_custom_tiers t where t.store_id = p_store_id and t.threshold_cents <= v_cents order by t.threshold_cents desc limit 1;
      end if;
      v_extra_count := jsonb_array_length(coalesce(v_item->'extras_ids','[]'::jsonb));
      v_weight := round((v_cents / 100.0) / v_price_per_kg * 1000);
      select jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name) into v_extras from public.products p where p.store_id = p_store_id and p.id in (select value::uuid from jsonb_array_elements_text(coalesce(v_item->'extras_ids','[]'::jsonb))) and p.type = 'extra' and p.is_available;
      v_final_item := jsonb_build_object('id', coalesce(v_base_item->>'id', replace(pg_catalog.gen_random_uuid()::text, '-', '')), 'mode', 'custom', 'customKind', coalesce(v_item->>'custom_kind','acai'), 'commercialConfigId', v_config_id, 'customValueCents', v_cents, 'price', v_cents / 100.0, 'includedExtrasCount', v_included, 'extrasIds', coalesce(v_item->'extras_ids','[]'::jsonb), 'extrasLabels', coalesce(v_extras,'[]'::jsonb), 'paidExtrasCount', greatest(v_extra_count - v_included, 0), 'paidExtrasUnitPrice', v_extra_price / 100.0, 'estimatedWeightGrams', v_weight);
      v_items_total := v_items_total + v_cents / 100.0 + greatest(v_extra_count - v_included, 0) * (v_extra_price / 100.0);
    end if;
    v_final_items := v_final_items || jsonb_build_array(v_final_item);
  end loop;

  update public.orders set items_total = v_items_total, total_final = v_items_total + public.orders.delivery_fee, items = v_final_items,
    custom_value_cents = case when jsonb_array_length(v_final_items) = 1 and v_final_items->0->>'mode' = 'custom' then (v_final_items->0->>'customValueCents')::integer else null end,
    estimated_weight_grams = case when jsonb_array_length(v_final_items) = 1 and v_final_items->0->>'mode' = 'custom' then (v_final_items->0->>'estimatedWeightGrams')::integer else null end,
    commercial_snapshot = jsonb_build_object('version', 2, 'items', v_final_items)
    where public.orders.id = v_id returning * into v_order;
  return query select v_order.id, v_order.tracking_code, v_order.order_code, v_order.items, v_order.items_total, v_order.delivery_fee, v_order.total_final;
end;
$$;
revoke all on function public.create_order_secure_commercial(uuid, jsonb, text) from public;
grant execute on function public.create_order_secure_commercial(uuid, jsonb, text) to anon, authenticated;

commit;
