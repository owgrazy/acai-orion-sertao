begin;

-- Convert only the Sertão legacy settings into the generalized commercial
-- structure. Existing legacy rows, conventional product prices and orders are
-- preserved. New modalities start disabled until the administrator enables them.
do $standardize$
declare
  v_store_id uuid;
  v_price_per_kg numeric;
  v_min integer;
  v_extra integer;
  v_weight boolean;
  v_guidance text;
  v_max integer;
  v_config_id uuid;
  v_group_id uuid;
  v_size record;
  v_mode record;
  v_option record;
begin
  select id into v_store_id from public.stores where slug = 'sertao' and is_active;
  if v_store_id is null then return; end if;

  select price_per_kg, custom_min_cents, extra_price_cents, show_weight_estimate, guidance_text
    into v_price_per_kg, v_min, v_extra, v_weight, v_guidance
  from public.store_commercial_settings where store_id = v_store_id;
  v_price_per_kg := coalesce(v_price_per_kg, 59.90);
  v_min := coalesce(v_min, 500);
  v_extra := coalesce(v_extra, 200);
  v_weight := coalesce(v_weight, false);
  select greatest(round(max(p.price) * 100)::integer, v_min) into v_max
  from public.products p where p.store_id = v_store_id and p.type = 'size' and p.is_available and p.price is not null;
  if v_max is null then return; end if;

  for v_mode in select * from (values
    ('acai', 'Açaí por valor', 'acai', 1),
    ('sorvete', 'Sorvete por valor', 'sorvete', 2),
    ('mix', 'Açaí + sorvete por valor', 'mix', 2)
  ) as modes(slug, name, product_group, max_flavors) loop
    select id into v_config_id from public.commercial_configurations where store_id = v_store_id and slug = v_mode.slug;
    if v_config_id is null then
      insert into public.commercial_configurations (store_id, slug, name, description, product_group, enabled, price_per_kg, custom_min_cents, custom_max_cents, extra_price_cents, show_weight_estimate, tier_mode, guidance_text, sort_order, selection_rules)
      values (v_store_id, v_mode.slug, v_mode.name, 'Escolha quanto deseja pagar em vez de selecionar um tamanho convencional.', v_mode.product_group, false, v_price_per_kg, v_min, v_max, v_extra, v_weight, 'automatic', v_guidance, case v_mode.slug when 'acai' then 10 when 'sorvete' then 11 else 12 end, jsonb_build_object('max_flavors', v_mode.max_flavors))
      returning id into v_config_id;
    end if;

    insert into public.commercial_configuration_tiers(configuration_id, threshold_cents, included_extras, linked_product_id)
    values (v_config_id, v_min, 4, null) on conflict (configuration_id, threshold_cents) do nothing;
    for v_size in select id, price, extras_limit from public.products where store_id = v_store_id and type = 'size' and is_available and price is not null order by price loop
      insert into public.commercial_configuration_tiers(configuration_id, threshold_cents, included_extras, linked_product_id)
      values (v_config_id, round(v_size.price * 100)::integer, greatest(coalesce(v_size.extras_limit, 0), 0), v_size.id)
      on conflict (configuration_id, threshold_cents) do nothing;
    end loop;

    if v_mode.slug in ('acai', 'mix') then
      v_group_id := null;
      insert into public.commercial_selection_groups(configuration_id, name, description, required, min_choices, max_choices, allow_repeat, extra_price_cents, enabled, sort_order)
      values (v_config_id, 'Tipo de açaí', 'Escolha a base do seu recipiente.', true, 1, 1, false, 0, true, 1)
      on conflict (configuration_id, name) do nothing returning id into v_group_id;
      if v_group_id is null then select id into v_group_id from public.commercial_selection_groups where configuration_id = v_config_id and name = 'Tipo de açaí'; end if;
      for v_option in select id from public.products where store_id = v_store_id and type = 'acai_type' and is_available loop
        insert into public.commercial_selection_options(group_id, product_id, sort_order) values (v_group_id, v_option.id, 0) on conflict (group_id, product_id) do nothing;
      end loop;
    end if;
    if v_mode.slug in ('sorvete', 'mix') then
      v_group_id := null;
      insert into public.commercial_selection_groups(configuration_id, name, description, required, min_choices, max_choices, allow_repeat, extra_price_cents, enabled, sort_order)
      values (v_config_id, 'Sabores de sorvete', 'Escolha até dois sabores.', true, 1, 2, false, 0, true, 2)
      on conflict (configuration_id, name) do nothing returning id into v_group_id;
      if v_group_id is null then select id into v_group_id from public.commercial_selection_groups where configuration_id = v_config_id and name = 'Sabores de sorvete'; end if;
      for v_option in select id from public.products where store_id = v_store_id and type = 'sorvete_flavor' and is_available loop
        insert into public.commercial_selection_options(group_id, product_id, sort_order) values (v_group_id, v_option.id, 0) on conflict (group_id, product_id) do nothing;
      end loop;
    end if;
  end loop;
end;
$standardize$;

commit;
