begin;

-- Store-facing operational information. These columns are additive and keep the
-- legacy address/whatsapp columns as compatibility fields for Sertão links.
alter table public.stores add column if not exists short_description text;
alter table public.stores add column if not exists cover_image_url text;
alter table public.stores add column if not exists address_street text;
alter table public.stores add column if not exists address_number text;
alter table public.stores add column if not exists address_neighborhood text;
alter table public.stores add column if not exists address_city text;
alter table public.stores add column if not exists address_complement text;
alter table public.stores add column if not exists address_reference text;
alter table public.stores add column if not exists maps_url text;

create index if not exists stores_public_profile_idx
  on public.stores (slug, is_active, public_ordering_enabled);

create or replace function public.get_store_profile_public(p_slug text)
returns table (
  id uuid,
  slug text,
  name text,
  short_description text,
  cover_image_url text,
  address text,
  address_street text,
  address_number text,
  address_neighborhood text,
  address_city text,
  address_complement text,
  address_reference text,
  maps_url text,
  whatsapp text,
  timezone text,
  open_time text,
  close_time text,
  force_closed boolean,
  is_active boolean,
  public_ordering_enabled boolean,
  is_open boolean
)
language sql
stable
security definer
set search_path = ''
as $$
  select s.id, s.slug, s.name, s.short_description, s.cover_image_url,
    s.address, s.address_street, s.address_number, s.address_neighborhood,
    s.address_city, s.address_complement, s.address_reference, s.maps_url,
    s.whatsapp, s.timezone, ss.open_time, ss.close_time,
    coalesce(ss.force_closed, s.force_closed, false), s.is_active,
    s.public_ordering_enabled,
    (
      s.is_active and s.public_ordering_enabled and not coalesce(ss.force_closed, s.force_closed, false)
      and case
        when ss.open_time is null or ss.close_time is null then false
        when ss.open_time = ss.close_time then true
        when ss.open_time < ss.close_time then
          (pg_catalog.timezone(s.timezone, pg_catalog.now())::time >= ss.open_time::time
           and pg_catalog.timezone(s.timezone, pg_catalog.now())::time <= ss.close_time::time)
        else
          (pg_catalog.timezone(s.timezone, pg_catalog.now())::time >= ss.open_time::time
           or pg_catalog.timezone(s.timezone, pg_catalog.now())::time <= ss.close_time::time)
      end
    ) as is_open
  from public.stores s
  left join public.store_settings ss on ss.store_id = s.id
  where s.slug = pg_catalog.lower(pg_catalog.btrim(p_slug))
    and s.is_active;
$$;

revoke all on function public.get_store_profile_public(text) from public;
grant execute on function public.get_store_profile_public(text) to anon, authenticated;

create or replace function public.save_store_profile(p_store_id uuid, p_data jsonb)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
begin
  if not public.is_admin_for_store(p_store_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.stores
  set name = pg_catalog.btrim(p_data->>'name'),
      short_description = nullif(pg_catalog.left(coalesce(p_data->>'short_description', ''), 300), ''),
      address_street = nullif(pg_catalog.left(coalesce(p_data->>'address_street', ''), 160), ''),
      address_number = nullif(pg_catalog.left(coalesce(p_data->>'address_number', ''), 30), ''),
      address_neighborhood = nullif(pg_catalog.left(coalesce(p_data->>'address_neighborhood', ''), 120), ''),
      address_city = nullif(pg_catalog.left(coalesce(p_data->>'address_city', ''), 120), ''),
      address_complement = nullif(pg_catalog.left(coalesce(p_data->>'address_complement', ''), 120), ''),
      address_reference = nullif(pg_catalog.left(coalesce(p_data->>'address_reference', ''), 200), ''),
      maps_url = nullif(pg_catalog.left(coalesce(p_data->>'maps_url', ''), 500), ''),
      whatsapp = nullif(pg_catalog.left(coalesce(p_data->>'whatsapp', ''), 20), ''),
      address = case when coalesce(p_data->>'address_street', '') <> '' or coalesce(p_data->>'address_number', '') <> '' or coalesce(p_data->>'address_neighborhood', '') <> '' or coalesce(p_data->>'address_city', '') <> '' then pg_catalog.concat_ws(', ', nullif(pg_catalog.btrim(p_data->>'address_street'), ''), nullif(pg_catalog.btrim(p_data->>'address_number'), ''), nullif(pg_catalog.btrim(p_data->>'address_neighborhood'), ''), nullif(pg_catalog.btrim(p_data->>'address_city'), '')) else address end
  where id = p_store_id;
  update public.store_settings
  set open_time = p_data->>'open_time', close_time = p_data->>'close_time', force_closed = coalesce((p_data->>'force_closed')::boolean, false)
  where store_id = p_store_id;
end;
$function$;

revoke all on function public.save_store_profile(uuid, jsonb) from public;
grant execute on function public.save_store_profile(uuid, jsonb) to authenticated;

-- Storage policies call this parser while evaluating the admin path. It is a
-- SECURITY DEFINER function with an empty search_path and only returns a store
-- id from the first path segment, so authenticated admins may execute it.
grant execute on function public.storage_store_id(text) to authenticated;

-- A single RPC keeps commercial rules, tiers and selection groups atomic. It is
-- invoker-side: RLS and is_admin_for_store still authorize every write.
create or replace function public.save_commercial_configuration_atomic(
  p_store_id uuid,
  p_configuration jsonb,
  p_tiers jsonb,
  p_groups jsonb
)
returns uuid
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_id uuid;
  v_slug text := pg_catalog.lower(pg_catalog.btrim(p_configuration->>'slug'));
  v_name text := pg_catalog.btrim(p_configuration->>'name');
  v_product_group text := coalesce(nullif(pg_catalog.btrim(p_configuration->>'product_group'), ''), 'catalog');
  v_price numeric := (p_configuration->>'price_per_kg')::numeric;
  v_min integer := (p_configuration->>'custom_min_cents')::integer;
  v_max integer := case when p_configuration->>'custom_max_cents' is null or p_configuration->>'custom_max_cents' = '' then null else (p_configuration->>'custom_max_cents')::integer end;
  v_extra integer := (p_configuration->>'extra_price_cents')::integer;
  v_tier jsonb;
  v_group jsonb;
  v_option uuid;
  v_group_id uuid;
begin
  if not public.is_admin_for_store(p_store_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if v_slug !~ '^[a-z0-9]+(?:-[a-z0-9]+)*$' or pg_catalog.length(v_name) < 2 or pg_catalog.length(v_name) > 120 then
    raise exception 'invalid commercial configuration' using errcode = '22023';
  end if;
  if v_price is null or v_price <= 0 or v_min is null or v_min <= 0 or v_extra is null or v_extra < 0 or (v_max is not null and v_max < v_min) then
    raise exception 'invalid commercial values' using errcode = '22023';
  end if;
  if p_configuration ? 'id' and nullif(p_configuration->>'id', '') is not null then
    v_id := (p_configuration->>'id')::uuid;
    update public.commercial_configurations
      set slug = v_slug, name = v_name,
        description = nullif(pg_catalog.left(coalesce(p_configuration->>'description', ''), 500), ''),
        product_group = v_product_group, enabled = coalesce((p_configuration->>'enabled')::boolean, false),
        price_per_kg = v_price, custom_min_cents = v_min, custom_max_cents = v_max,
        extra_price_cents = v_extra, show_weight_estimate = coalesce((p_configuration->>'show_weight_estimate')::boolean, false),
        tier_mode = case when p_configuration->>'tier_mode' = 'automatic' then 'automatic' else 'manual' end,
        guidance_text = nullif(pg_catalog.left(coalesce(p_configuration->>'guidance_text', ''), 1000), ''),
        sort_order = coalesce((p_configuration->>'sort_order')::integer, 0),
        selection_rules = coalesce(p_configuration->'selection_rules', '{}'::jsonb), updated_at = pg_catalog.now()
      where id = v_id and store_id = p_store_id;
    if not found then raise exception 'commercial configuration not found' using errcode = '22023'; end if;
  else
    insert into public.commercial_configurations (store_id, slug, name, description, product_group, enabled, price_per_kg, custom_min_cents, custom_max_cents, extra_price_cents, show_weight_estimate, tier_mode, guidance_text, sort_order, selection_rules)
    values (p_store_id, v_slug, v_name, nullif(pg_catalog.left(coalesce(p_configuration->>'description', ''), 500), ''), v_product_group, coalesce((p_configuration->>'enabled')::boolean, false), v_price, v_min, v_max, v_extra, coalesce((p_configuration->>'show_weight_estimate')::boolean, false), case when p_configuration->>'tier_mode' = 'automatic' then 'automatic' else 'manual' end, nullif(pg_catalog.left(coalesce(p_configuration->>'guidance_text', ''), 1000), ''), coalesce((p_configuration->>'sort_order')::integer, 0), coalesce(p_configuration->'selection_rules', '{}'::jsonb)) returning id into v_id;
  end if;

  delete from public.commercial_configuration_tiers where configuration_id = v_id;
  for v_tier in select value from pg_catalog.jsonb_array_elements(coalesce(p_tiers, '[]'::jsonb)) loop
    if (v_tier->>'threshold_cents')::integer <= 0 or (v_tier->>'included_extras')::integer < 0 then raise exception 'invalid commercial tier' using errcode = '22023'; end if;
    if nullif(v_tier->>'linked_product_id', '') is not null and not exists (select 1 from public.products p where p.id = (v_tier->>'linked_product_id')::uuid and p.store_id = p_store_id and p.type = 'size') then raise exception 'invalid linked product' using errcode = '22023'; end if;
    insert into public.commercial_configuration_tiers(configuration_id, threshold_cents, included_extras, linked_product_id) values (v_id, (v_tier->>'threshold_cents')::integer, (v_tier->>'included_extras')::integer, nullif(v_tier->>'linked_product_id', '')::uuid);
  end loop;

  delete from public.commercial_selection_groups where configuration_id = v_id;
  for v_group in select value from pg_catalog.jsonb_array_elements(coalesce(p_groups, '[]'::jsonb)) loop
    if pg_catalog.length(pg_catalog.btrim(v_group->>'name')) < 1 or (v_group->>'min_choices')::integer < 0 or (v_group->>'max_choices')::integer < (v_group->>'min_choices')::integer then raise exception 'invalid selection group' using errcode = '22023'; end if;
    insert into public.commercial_selection_groups(configuration_id, name, description, required, min_choices, max_choices, allow_repeat, extra_price_cents, enabled, sort_order)
    values (v_id, pg_catalog.left(pg_catalog.btrim(v_group->>'name'), 80), nullif(pg_catalog.left(coalesce(v_group->>'description', ''), 300), ''), coalesce((v_group->>'required')::boolean, false), (v_group->>'min_choices')::integer, (v_group->>'max_choices')::integer, coalesce((v_group->>'allow_repeat')::boolean, false), coalesce((v_group->>'extra_price_cents')::integer, 0), coalesce((v_group->>'enabled')::boolean, true), coalesce((v_group->>'sort_order')::integer, 0)) returning id into v_group_id;
    for v_option in select value::text::uuid from pg_catalog.jsonb_array_elements_text(coalesce(v_group->'option_ids', '[]'::jsonb)) loop
      if not exists (select 1 from public.products p where p.id = v_option and p.store_id = p_store_id) then raise exception 'selection option belongs to another store' using errcode = '22023'; end if;
      insert into public.commercial_selection_options(group_id, product_id, sort_order) values (v_group_id, v_option, (select count(*)::integer from public.commercial_selection_options where group_id = v_group_id));
    end loop;
  end loop;
  return v_id;
end;
$function$;

revoke all on function public.save_commercial_configuration_atomic(uuid, jsonb, jsonb, jsonb) from public;
grant execute on function public.save_commercial_configuration_atomic(uuid, jsonb, jsonb, jsonb) to authenticated;

commit;
