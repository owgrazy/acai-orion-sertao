-- Fictional local-only catalog for visual review and flow testing.
-- No production users, orders, addresses, or customer data are inserted.

insert into public.stores (slug, name, timezone, is_active, public_ordering_enabled, open_time, close_time, force_closed)
values
  ('taiba', 'Taíba', 'America/Fortaleza', true, true, '17:00', '23:00', false)
on conflict (slug) do update set
  name = excluded.name,
  timezone = excluded.timezone,
  is_active = excluded.is_active,
  public_ordering_enabled = excluded.public_ordering_enabled,
  open_time = excluded.open_time,
  close_time = excluded.close_time,
  force_closed = excluded.force_closed;

update public.stores
set public_ordering_enabled = true,
    open_time = coalesce(open_time, '18:00'),
    close_time = coalesce(close_time, '23:30'),
    force_closed = false
where slug in ('sertao', 'taiba');

insert into public.store_settings (id, store_id, open_time, close_time, force_closed)
select 1, id, '18:00', '23:30', false from public.stores where slug = 'sertao'
on conflict (id) do update set store_id = excluded.store_id, open_time = excluded.open_time, close_time = excluded.close_time, force_closed = excluded.force_closed;

insert into public.store_settings (id, store_id, open_time, close_time, force_closed)
select 2, id, '17:00', '23:00', false from public.stores where slug = 'taiba'
on conflict (id) do update set store_id = excluded.store_id, open_time = excluded.open_time, close_time = excluded.close_time, force_closed = excluded.force_closed;

insert into public.delivery_areas (name, fee, is_active, sort_order, store_id)
select 'Centro - Sertão', 4.00, true, 1, id from public.stores where slug = 'sertao'
on conflict (name) do nothing;
insert into public.delivery_areas (name, fee, is_active, sort_order, store_id)
select 'Centro - Taíba', 5.00, true, 1, id from public.stores where slug = 'taiba'
on conflict (name) do nothing;

insert into public.products (id, type, name, category, is_available, sort_order, price, size_ml, extras_limit, description, store_id)
values
  ('10000000-0000-4000-8000-000000000001', 'size', 'Açaí 300ml', 'Tamanhos', true, 1, 14.90, 300, 2, 'Base cremosa de açaí', (select id from public.stores where slug = 'sertao')),
  ('10000000-0000-4000-8000-000000000002', 'acai_type', 'Açaí tradicional', 'Bases', true, 1, 0, null, null, 'Açaí puro', (select id from public.stores where slug = 'sertao')),
  ('10000000-0000-4000-8000-000000000003', 'extra', 'Leite em pó', 'Adicionais', true, 1, 2.00, null, null, 'Leite em pó cremoso', (select id from public.stores where slug = 'sertao')),
  ('20000000-0000-4000-8000-000000000001', 'size', 'Açaí 400ml', 'Tamanhos', true, 1, 17.90, 400, 3, 'Base cremosa de açaí', (select id from public.stores where slug = 'taiba')),
  ('20000000-0000-4000-8000-000000000002', 'acai_type', 'Açaí com cupuaçu', 'Bases', true, 1, 0, null, null, 'Açaí com toque de cupuaçu', (select id from public.stores where slug = 'taiba')),
  ('20000000-0000-4000-8000-000000000003', 'extra', 'Granola crocante', 'Adicionais', true, 1, 2.50, null, null, 'Granola crocante', (select id from public.stores where slug = 'taiba'))
on conflict (id) do update set
  name = excluded.name, category = excluded.category, is_available = excluded.is_available,
  sort_order = excluded.sort_order, price = excluded.price, size_ml = excluded.size_ml,
  extras_limit = excluded.extras_limit, description = excluded.description, store_id = excluded.store_id;

insert into public.store_commercial_settings (store_id, price_per_kg, custom_enabled, custom_min_cents, custom_max_cents, extra_price_cents, show_weight_estimate, guidance_text)
select id, 59.90, true, 500, 12000, 200, true, 'Monte seu açaí com liberdade.' from public.stores where slug in ('sertao', 'taiba')
on conflict (store_id) do update set price_per_kg = excluded.price_per_kg, custom_enabled = excluded.custom_enabled, custom_min_cents = excluded.custom_min_cents, custom_max_cents = excluded.custom_max_cents, extra_price_cents = excluded.extra_price_cents, show_weight_estimate = excluded.show_weight_estimate, guidance_text = excluded.guidance_text;

insert into public.store_custom_tiers (store_id, threshold_cents, included_extras, linked_product_id)
select s.id, 500, 1, p.id from public.stores s join public.products p on p.store_id = s.id and p.type = 'size' where s.slug in ('sertao', 'taiba')
on conflict (store_id, threshold_cents) do update set included_extras = excluded.included_extras, linked_product_id = excluded.linked_product_id;

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('product-images', 'product-images', true, 5242880, array['image/jpeg','image/png','image/webp','image/gif'])
on conflict (id) do update set public = true, file_size_limit = 5242880, allowed_mime_types = excluded.allowed_mime_types;

-- Local-only Taíba commercial setup. The R$ 100,00 maximum is provisional
-- for homologation and is intentionally not applied to Sertão.
do $$
declare
  v_store_id uuid;
  v_config_id uuid;
  v_group_id uuid;
begin
  select id into v_store_id from public.stores where slug = 'taiba';
  if v_store_id is null then return; end if;

  update public.products set price = case size_ml when 400 then 21.99 when 500 then 26.99 when 750 then 39.99 when 900 then 47.99 else price end,
    extras_limit = case size_ml when 400 then 4 when 500 then 6 when 750 then 6 when 900 then 7 else extras_limit end
  where store_id = v_store_id and type = 'size' and size_ml in (400, 500, 750, 900);

  insert into public.store_commercial_settings (store_id, price_per_kg, custom_enabled, custom_min_cents, custom_max_cents, extra_price_cents, show_weight_estimate, tier_mode, guidance_text)
  values (v_store_id, 51.99, true, 500, 4799, 200, true, 'automatic', 'Máximo inicial por recipiente: R$ 47,99, calculado pelo maior tamanho elegível.')
  on conflict (store_id) do update set price_per_kg = excluded.price_per_kg, custom_enabled = excluded.custom_enabled, custom_min_cents = excluded.custom_min_cents, custom_max_cents = excluded.custom_max_cents, extra_price_cents = excluded.extra_price_cents, show_weight_estimate = excluded.show_weight_estimate, tier_mode = excluded.tier_mode, guidance_text = excluded.guidance_text;

  insert into public.commercial_configurations (store_id, slug, name, description, product_group, enabled, price_per_kg, custom_min_cents, custom_max_cents, extra_price_cents, show_weight_estimate, tier_mode, guidance_text, sort_order, selection_rules)
  values
    (v_store_id, 'acai', 'Açaí por valor', 'Monte seu açaí de acordo com seu orçamento.', 'acai', true, 51.99, 500, 4799, 200, true, 'automatic', 'Máximo inicial por recipiente: R$ 47,99, calculado pelo maior tamanho elegível.', 10, '{"max_flavors":1}'::jsonb),
    (v_store_id, 'sorvete', 'Sorvete por valor', 'Escolha até dois sabores no mesmo recipiente.', 'sorvete', true, 51.99, 500, 4799, 200, true, 'automatic', 'Máximo inicial por recipiente: R$ 47,99, calculado pelo maior tamanho elegível.', 11, '{"max_flavors":2}'::jsonb),
    (v_store_id, 'mix', 'Açaí + sorvete por valor', 'Combine um tipo de açaí e até dois sabores de sorvete.', 'mix', true, 51.99, 500, 4799, 200, true, 'automatic', 'Uma única faixa de adicionais para o recipiente misto. Máximo inicial por recipiente: R$ 47,99.', 12, '{"max_flavors":2}'::jsonb)
  on conflict (store_id, slug) do update set name = excluded.name, description = excluded.description, product_group = excluded.product_group, enabled = excluded.enabled, price_per_kg = excluded.price_per_kg, custom_min_cents = excluded.custom_min_cents, custom_max_cents = excluded.custom_max_cents, extra_price_cents = excluded.extra_price_cents, show_weight_estimate = excluded.show_weight_estimate, tier_mode = excluded.tier_mode, guidance_text = excluded.guidance_text, sort_order = excluded.sort_order, selection_rules = excluded.selection_rules, updated_at = now();

  delete from public.commercial_configuration_tiers where configuration_id in (select id from public.commercial_configurations where store_id = v_store_id);
  insert into public.commercial_configuration_tiers (configuration_id, threshold_cents, included_extras, linked_product_id)
  select c.id, t.threshold_cents, t.included_extras, p.id
  from public.commercial_configurations c
  cross join (values (500, 4, 400), (2699, 6, 500), (4799, 7, 900)) as t(threshold_cents, included_extras, size_ml)
  left join public.products p on p.store_id = v_store_id and p.type = 'size' and p.size_ml = t.size_ml
  where c.store_id = v_store_id and c.slug in ('acai', 'sorvete', 'mix');

  delete from public.commercial_selection_options where group_id in (select g.id from public.commercial_selection_groups g join public.commercial_configurations c on c.id = g.configuration_id where c.store_id = v_store_id);
  delete from public.commercial_selection_groups where configuration_id in (select id from public.commercial_configurations where store_id = v_store_id);

  insert into public.commercial_selection_groups (configuration_id, name, description, required, min_choices, max_choices, allow_repeat, extra_price_cents, enabled, sort_order)
  select c.id, g.name, g.description, true, 1, g.max_choices, false, 0, true, g.sort_order
  from public.commercial_configurations c
  cross join (values ('acai', 'Tipo de açaí', 'Escolha um tipo de açaí.', 1, 0), ('sorvete', 'Sabores de sorvete', 'Escolha até dois sabores.', 2, 0), ('mix', 'Tipo de açaí', 'Escolha um tipo de açaí.', 1, 0), ('mix', 'Sabores de sorvete', 'Escolha até dois sabores.', 2, 1)) as g(config_slug, name, description, max_choices, sort_order)
  where c.store_id = v_store_id and c.slug = g.config_slug;

  insert into public.commercial_selection_options (group_id, product_id, sort_order)
  select g.id, p.id, row_number() over (partition by g.id order by p.sort_order, p.name)::integer
  from public.commercial_selection_groups g
  join public.commercial_configurations c on c.id = g.configuration_id and c.store_id = v_store_id
  join public.products p on p.store_id = v_store_id and p.is_available and ((g.name = 'Tipo de açaí' and p.type = 'acai_type') or (g.name = 'Sabores de sorvete' and p.type = 'sorvete_flavor'));
end $$;
