begin;

-- The existing per-store legacy setting is the compatibility source for the
-- global custom-sales switch. It is preserved and now also gates generalized
-- configurations and the secure order RPC.

create or replace function public.get_store_commercial_config(p_slug text)
returns table(store_id uuid, slug text, price_per_kg numeric, custom_enabled boolean, custom_min_cents integer, custom_max_cents integer, extra_price_cents integer, show_weight_estimate boolean, tier_mode text, guidance_text text, tiers jsonb)
language sql stable security definer set search_path = '' as $$
  select s.id, s.slug, coalesce(c.price_per_kg, 0),
    coalesce(c.custom_enabled, false),
    coalesce(c.custom_min_cents, 500), public.get_store_custom_max_cents(s.id), coalesce(c.extra_price_cents, 200), coalesce(c.show_weight_estimate, false), coalesce(c.tier_mode, 'manual'), c.guidance_text,
    coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'threshold_cents', t.threshold_cents, 'included_extras', t.included_extras, 'linked_product_id', t.linked_product_id) order by t.threshold_cents) from public.store_custom_tiers t where t.store_id = s.id), '[]'::jsonb)
  from public.stores s left join public.store_commercial_settings c on c.store_id = s.id
  where s.slug = pg_catalog.lower(pg_catalog.btrim(p_slug)) and s.is_active and s.public_ordering_enabled;
$$;

create or replace function public.get_store_commercial_configurations(p_slug text)
returns table(id uuid, store_id uuid, slug text, name text, description text, product_group text, enabled boolean, price_per_kg numeric, custom_min_cents integer, custom_max_cents integer, extra_price_cents integer, show_weight_estimate boolean, tier_mode text, guidance_text text, sort_order integer, selection_rules jsonb, tiers jsonb, groups jsonb)
language sql stable security definer set search_path = '' as $$
  select c.id, c.store_id, c.slug, c.name, c.description, c.product_group, c.enabled, c.price_per_kg, c.custom_min_cents, public.get_commercial_max_cents(c.id), c.extra_price_cents, c.show_weight_estimate, c.tier_mode, c.guidance_text, c.sort_order, c.selection_rules,
    coalesce((select jsonb_agg(jsonb_build_object('id', t.id, 'threshold_cents', t.threshold_cents, 'included_extras', t.included_extras, 'linked_product_id', t.linked_product_id) order by t.threshold_cents) from public.commercial_configuration_tiers t where t.configuration_id = c.id), '[]'::jsonb),
    coalesce((select jsonb_agg(jsonb_build_object('id', g.id, 'name', g.name, 'description', g.description, 'required', g.required, 'min_choices', g.min_choices, 'max_choices', g.max_choices, 'allow_repeat', g.allow_repeat, 'extra_price_cents', g.extra_price_cents, 'sort_order', g.sort_order) order by g.sort_order, g.name) from public.commercial_selection_groups g where g.configuration_id = c.id and g.enabled), '[]'::jsonb)
  from public.commercial_configurations c join public.stores s on s.id = c.store_id
  where s.slug = pg_catalog.lower(pg_catalog.btrim(p_slug)) and s.is_active and s.public_ordering_enabled
    and coalesce((select cs.custom_enabled from public.store_commercial_settings cs where cs.store_id = s.id), false)
    and c.enabled
  order by c.sort_order, c.name;
$$;

revoke all on function public.get_store_commercial_config(text) from public;
grant execute on function public.get_store_commercial_config(text) to anon, authenticated;
revoke all on function public.get_store_commercial_configurations(text) from public;
grant execute on function public.get_store_commercial_configurations(text) to anon, authenticated;

commit;
