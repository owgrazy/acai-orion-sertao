begin;

-- The commercial order function is defined explicitly.  It must not inspect
-- or rewrite its own source text: doing so is order- and formatting-dependent
-- and can silently produce a partial security fix.
create or replace function public.create_order_secure_commercial(
  p_store_id uuid, p_order jsonb, p_idempotency_key text default null
)
returns table(id uuid, tracking_code text, order_code text, items jsonb, items_total numeric, delivery_fee numeric, total_final numeric)
language plpgsql security definer set search_path = ''
as $function$
declare
  v_item jsonb; v_base jsonb; v_order public.orders%rowtype; v_id uuid;
  v_tracking text; v_order_code text; v_base_items jsonb; v_final_items jsonb := '[]'::jsonb;
  v_cents integer; v_extra_count integer; v_included integer; v_weight integer;
  v_items_total numeric := 0; v_delivery_fee numeric; v_total_final numeric; v_extras jsonb;
  v_proxy_items jsonb := '[]'::jsonb; v_mode text; v_config_id uuid; v_kind text;
  v_price_per_kg numeric; v_min integer; v_max integer; v_extra_price integer;
  v_custom_enabled boolean; v_guidance text; v_max_flavors integer := 3;
  v_tier_threshold integer; v_duplicate_count integer; v_index integer := 0;
  v_base_item jsonb; v_final_item jsonb;
begin
  if jsonb_typeof(p_order) <> 'object'
     or jsonb_typeof(p_order->'items') <> 'array'
     or jsonb_array_length(coalesce(p_order->'items','[]'::jsonb)) < 1 then
    raise exception 'items required' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_order->'items') loop
    v_mode := coalesce(v_item->>'mode', '');
    if v_mode <> 'custom' then
      v_proxy_items := v_proxy_items || jsonb_build_array(v_item);
      continue;
    end if;
    v_cents := (v_item->>'custom_value_cents')::integer;
    v_config_id := nullif(v_item->>'commercial_config_id','')::uuid;
    v_kind := coalesce(v_item->>'custom_kind', 'acai');
    v_max_flavors := 3;
    if v_config_id is null and exists (select 1 from public.commercial_configurations c where c.store_id = p_store_id and c.enabled) then
      select c.id into v_config_id from public.commercial_configurations c
      where c.store_id = p_store_id and c.slug = lower(coalesce(v_item->>'custom_kind', 'acai')) and c.enabled
      order by c.sort_order, c.id limit 1;
      if v_config_id is null then raise exception 'commercial configuration required' using errcode = '22023'; end if;
    end if;
    if v_config_id is not null then
      select c.price_per_kg, c.custom_min_cents, public.get_commercial_max_cents(c.id), c.extra_price_cents,
             c.enabled, c.guidance_text, greatest(coalesce((c.selection_rules->>'max_flavors')::integer, 3), 1)
      into v_price_per_kg, v_min, v_max, v_extra_price, v_custom_enabled, v_guidance, v_max_flavors
      from public.commercial_configurations c where c.id = v_config_id and c.store_id = p_store_id and c.enabled;
      if not found then raise exception 'commercial configuration not found' using errcode = '22023'; end if;
    else
      select s.price_per_kg, s.custom_min_cents, public.get_store_custom_max_cents(s.store_id), s.extra_price_cents,
             s.custom_enabled, s.guidance_text
      into v_price_per_kg, v_min, v_max, v_extra_price, v_custom_enabled, v_guidance
      from public.store_commercial_settings s where s.store_id = p_store_id;
      if not found then raise exception 'custom mode disabled' using errcode = '22023'; end if;
    end if;
    if not coalesce((select cs.custom_enabled from public.store_commercial_settings cs where cs.store_id = p_store_id), false)
       or not v_custom_enabled or v_max is null or v_cents < v_min or v_cents > v_max then
      raise exception 'custom value outside limits' using errcode = '22023';
    end if;
    if v_config_id is not null then
      select t.included_extras, t.threshold_cents into v_included, v_tier_threshold
      from public.commercial_configuration_tiers t where t.configuration_id = v_config_id and t.threshold_cents <= v_cents
      order by t.threshold_cents desc limit 1;
    else
      select t.included_extras, t.threshold_cents into v_included, v_tier_threshold
      from public.store_custom_tiers t where t.store_id = p_store_id and t.threshold_cents <= v_cents
      order by t.threshold_cents desc limit 1;
    end if;
    if not found then raise exception 'custom tiers incomplete' using errcode = '22023'; end if;
    v_extra_count := jsonb_array_length(coalesce(v_item->'extras_ids','[]'::jsonb));
    if v_extra_count > 30 then raise exception 'too many extras' using errcode = '22023'; end if;
    select count(*) into v_duplicate_count from public.products p
    where p.store_id = p_store_id and p.id in (select value::uuid from jsonb_array_elements_text(coalesce(v_item->'extras_ids','[]'::jsonb)))
      and p.type = 'extra' and p.is_available;
    if v_duplicate_count <> v_extra_count then raise exception 'invalid extras' using errcode = '22023'; end if;
    if v_price_per_kg <= 0 then raise exception 'invalid price per kg' using errcode = '22023'; end if;
    if v_kind in ('acai', 'mix') and not exists (select 1 from public.products p where p.id = nullif(v_item->>'acai_type_id','')::uuid and p.store_id = p_store_id and p.type = 'acai_type' and p.is_available) then raise exception 'invalid acai' using errcode = '22023'; end if;
    if v_kind in ('sorvete', 'mix') then
      if jsonb_array_length(coalesce(v_item->'sorvete_ids','[]'::jsonb)) < 1 or jsonb_array_length(coalesce(v_item->'sorvete_ids','[]'::jsonb)) > v_max_flavors then raise exception 'invalid flavor count' using errcode = '22023'; end if;
    elsif jsonb_array_length(coalesce(v_item->'sorvete_ids','[]'::jsonb)) <> 0 then raise exception 'invalid flavors for acai' using errcode = '22023';
    end if;
    if v_kind = 'sorvete' then
      v_proxy_items := v_proxy_items || jsonb_build_array(jsonb_build_object('mode','sorvete','size_id',(select p.id from public.products p where p.store_id = p_store_id and p.type = 'size' and p.is_available order by p.extras_limit desc nulls last limit 1),'sorvete_ids',coalesce(v_item->'sorvete_ids','[]'::jsonb),'extras_ids',coalesce(v_item->'extras_ids','[]'::jsonb)));
    elsif v_kind = 'mix' then
      v_proxy_items := v_proxy_items || jsonb_build_array(jsonb_build_object('mode','mix','size_id',(select p.id from public.products p where p.store_id = p_store_id and p.type = 'size' and p.is_available order by p.extras_limit desc nulls last limit 1),'acai_type_id',nullif(v_item->>'acai_type_id','')::uuid,'sorvete_ids',coalesce(v_item->'sorvete_ids','[]'::jsonb),'extras_ids',coalesce(v_item->'extras_ids','[]'::jsonb)));
    else
      v_proxy_items := v_proxy_items || jsonb_build_array(jsonb_build_object('mode','acai','size_id',(select p.id from public.products p where p.store_id = p_store_id and p.type = 'size' and p.is_available order by p.extras_limit desc nulls last limit 1),'acai_type_id',nullif(v_item->>'acai_type_id','')::uuid,'sorvete_ids','[]'::jsonb,'extras_ids',coalesce(v_item->'extras_ids','[]'::jsonb)));
    end if;
  end loop;

  v_base := p_order || jsonb_build_object('items', v_proxy_items, '_commercial_fingerprint', md5(coalesce(p_order, '{}'::jsonb)::text));
  select r.id, r.tracking_code, r.order_code, r.items, r.items_total, r.delivery_fee, r.total_final
  into v_id, v_tracking, v_order_code, v_base_items, v_items_total, v_delivery_fee, v_total_final
  from public.create_order_secure_for_store(p_store_id, v_base, p_idempotency_key) r;

  v_items_total := 0; v_index := 0;
  for v_item in select value from jsonb_array_elements(p_order->'items') loop
    v_index := v_index + 1; v_base_item := v_base_items->(v_index - 1);
    if v_item->>'mode' <> 'custom' then
      v_final_item := v_base_item;
      select s.extra_price_cents into v_extra_price from public.store_commercial_settings s where s.store_id = p_store_id;
      if v_extra_price is not null and v_base_item ? 'paidExtrasUnitPrice' then v_final_item := jsonb_set(v_final_item, '{paidExtrasUnitPrice}', to_jsonb(v_extra_price / 100.0)); end if;
      v_items_total := v_items_total + coalesce((v_base_item->>'price')::numeric, 0) + coalesce((v_base_item->>'paidExtrasCount')::numeric, 0) * coalesce(v_extra_price / 100.0, (v_base_item->>'paidExtrasUnitPrice')::numeric, 0);
    else
      v_cents := (v_item->>'custom_value_cents')::integer;
      v_config_id := nullif(v_item->>'commercial_config_id','')::uuid;
      if v_config_id is null and exists (select 1 from public.commercial_configurations c where c.store_id = p_store_id and c.enabled) then
        select c.id into v_config_id from public.commercial_configurations c where c.store_id = p_store_id and c.slug = lower(coalesce(v_item->>'custom_kind', 'acai')) and c.enabled order by c.sort_order, c.id limit 1;
      end if;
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
      v_final_item := jsonb_build_object('id', coalesce(v_base_item->>'id', replace(pg_catalog.gen_random_uuid()::text, '-', '')), 'mode', 'custom', 'customKind', coalesce(v_item->>'custom_kind','acai'), 'commercialConfigId', v_config_id, 'customValueCents', v_cents, 'price', v_cents / 100.0, 'includedExtrasCount', v_included, 'acaiTypeId', v_base_item->'acaiTypeId', 'acaiTypeLabel', v_base_item->'acaiTypeLabel', 'sorveteIds', coalesce(v_base_item->'sorveteIds','[]'::jsonb), 'sorveteLabels', coalesce(v_base_item->'sorveteLabels','[]'::jsonb), 'extrasIds', coalesce(v_item->'extras_ids','[]'::jsonb), 'extrasLabels', coalesce(v_extras,'[]'::jsonb), 'paidExtrasCount', greatest(v_extra_count - v_included, 0), 'paidExtrasUnitPrice', v_extra_price / 100.0, 'estimatedWeightGrams', v_weight);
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
$function$;

revoke all on function public.create_order_secure_commercial(uuid, jsonb, text) from public;
grant execute on function public.create_order_secure_commercial(uuid, jsonb, text) to anon, authenticated;

commit;
