begin;

-- Commercial limits are per recipient. The server derives the maximum from
-- the highest eligible conventional size instead of trusting a stale field.
create or replace function public.get_commercial_max_cents(p_configuration_id uuid)
returns integer
language plpgsql
stable
security definer
set search_path = ''
as $$
declare
  v_store_id uuid;
begin
  select c.store_id into v_store_id
  from public.commercial_configurations c
  where c.id = p_configuration_id and c.enabled;

  return (
    select max(round(p.price * 100)::integer)
    from public.products p
    where p.store_id = v_store_id
      and p.type = 'size'
      and p.is_available
      and p.price is not null
  );
end;
$$;

create or replace function public.get_store_custom_max_cents(p_store_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select max(round(p.price * 100)::integer)
  from public.products p
  where p.store_id = p_store_id
    and p.type = 'size'
    and p.is_available
    and p.price is not null;
$$;

revoke all on function public.get_commercial_max_cents(uuid) from public, anon, authenticated;
revoke all on function public.get_store_custom_max_cents(uuid) from public, anon, authenticated;

-- The first automatic tier starts at the configured minimum. A linked size
-- supplies the extras count; its price updates only subsequent thresholds.
create or replace function public.sync_general_commercial_tier()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update public.commercial_configuration_tiers
    set linked_product_id = null
    where linked_product_id = old.id;
    return old;
  end if;

  update public.commercial_configuration_tiers t
  set threshold_cents = case
        when p.size_ml = (
          select min(first.size_ml)
          from public.commercial_configuration_tiers first_t
          join public.products first on first.id = first_t.linked_product_id
          where first_t.configuration_id = t.configuration_id
            and first.type = 'size'
            and first.is_available
        ) then coalesce((select c.custom_min_cents from public.commercial_configurations c where c.id = t.configuration_id), t.threshold_cents)
        else round(new.price * 100)::integer
      end,
      included_extras = greatest(coalesce(new.extras_limit, 0), 0)
  from public.products p
  where t.linked_product_id = new.id
    and p.id = new.id
    and new.type = 'size'
    and new.price is not null;
  return new;
end;
$$;

drop trigger if exists products_sync_general_commercial_tier on public.products;
create trigger products_sync_general_commercial_tier
after insert or update of price, extras_limit, type, is_available or delete on public.products
for each row execute function public.sync_general_commercial_tier();

create or replace function public.sync_custom_tier_from_product()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if tg_op = 'DELETE' then
    update public.store_custom_tiers set linked_product_id = null where linked_product_id = old.id;
    return old;
  end if;

  update public.store_custom_tiers t
  set threshold_cents = case
        when p.size_ml = (
          select min(first.size_ml)
          from public.store_custom_tiers first_t
          join public.products first on first.id = first_t.linked_product_id
          where first_t.store_id = t.store_id
            and first.type = 'size'
            and first.is_available
        ) then coalesce((select s.custom_min_cents from public.store_commercial_settings s where s.store_id = t.store_id), t.threshold_cents)
        else round(new.price * 100)::integer
      end,
      included_extras = greatest(coalesce(new.extras_limit, 0), 0)
  from public.products p
  where t.linked_product_id = new.id
    and p.id = new.id
    and new.type = 'size'
    and new.price is not null;
  return new;
end;
$$;

drop trigger if exists products_sync_custom_tier on public.products;
create trigger products_sync_custom_tier
after insert or update of price, extras_limit, type, is_available or delete on public.products
for each row execute function public.sync_custom_tier_from_product();

-- Expose the derived maximum to the public configuration RPCs.
create or replace function public.get_store_commercial_config(p_slug text)
returns table(store_id uuid, slug text, price_per_kg numeric, custom_enabled boolean, custom_min_cents integer, custom_max_cents integer, extra_price_cents integer, show_weight_estimate boolean, tier_mode text, guidance_text text, tiers jsonb)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.slug, coalesce(c.price_per_kg, 0), coalesce(c.custom_enabled, false), coalesce(c.custom_min_cents, 500), public.get_store_custom_max_cents(s.id), coalesce(c.extra_price_cents, 200), coalesce(c.show_weight_estimate, false), coalesce(c.tier_mode, 'manual'), c.guidance_text,
    coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'included_extras', t.included_extras, 'threshold_cents', t.threshold_cents, 'linked_product_id', t.linked_product_id) order by t.threshold_cents) from public.store_custom_tiers t where t.store_id = s.id), '[]'::jsonb)
  from public.stores s left join public.store_commercial_settings c on c.store_id = s.id
  where s.slug = lower(trim(p_slug)) and s.is_active and s.public_ordering_enabled;
$$;

create or replace function public.get_store_commercial_configurations(p_slug text)
returns table(id uuid, store_id uuid, slug text, name text, description text, product_group text, enabled boolean, price_per_kg numeric, custom_min_cents integer, custom_max_cents integer, extra_price_cents integer, show_weight_estimate boolean, tier_mode text, guidance_text text, sort_order integer, selection_rules jsonb, tiers jsonb, groups jsonb)
language sql stable security definer set search_path = ''
as $$
  select c.id, c.store_id, c.slug, c.name, c.description, c.product_group, c.enabled, c.price_per_kg, c.custom_min_cents, public.get_commercial_max_cents(c.id), c.extra_price_cents, c.show_weight_estimate, c.tier_mode, c.guidance_text, c.sort_order, c.selection_rules,
    coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'threshold_cents', t.threshold_cents, 'included_extras', t.included_extras, 'linked_product_id', t.linked_product_id) order by t.threshold_cents) from public.commercial_configuration_tiers t where t.configuration_id = c.id), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'description', g.description, 'required', g.required, 'min_choices', g.min_choices, 'max_choices', g.max_choices, 'allow_repeat', g.allow_repeat, 'extra_price_cents', g.extra_price_cents, 'sort_order', g.sort_order) order by g.sort_order, g.name) from public.commercial_selection_groups g where g.configuration_id = c.id and g.enabled), '[]'::jsonb)
  from public.commercial_configurations c join public.stores s on s.id = c.store_id
  where s.slug = lower(trim(p_slug)) and s.is_active and s.public_ordering_enabled and c.enabled
  order by c.sort_order, c.name;
$$;

commit;
