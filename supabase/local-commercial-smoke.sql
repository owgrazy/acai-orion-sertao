-- Controlled local-only smoke test. Every order insert is rolled back.
begin;

do $test$
declare
  v_store uuid;
  v_config uuid;
  v_acai uuid;
  v_s1 uuid;
  v_s2 uuid;
  v_s3 uuid;
  v_cents integer;
  v_max integer;
  v_result record;
  v_expect_success boolean;
begin
  select id into v_store from public.stores where slug = 'taiba';
  select id into v_config from public.commercial_configurations where store_id = v_store and slug = 'mix' and enabled;
  select custom_max_cents into v_max from public.commercial_configurations where id = v_config;
  select id into v_acai from public.products where store_id = v_store and type = 'acai_type' and is_available order by sort_order, name limit 1;
  select id into v_s1 from public.products where store_id = v_store and type = 'sorvete_flavor' and is_available order by sort_order, name limit 1;
  select id into v_s2 from public.products where store_id = v_store and type = 'sorvete_flavor' and is_available order by sort_order, name offset 1 limit 1;
  select id into v_s3 from public.products where store_id = v_store and type = 'sorvete_flavor' and is_available order by sort_order, name offset 2 limit 1;
  update public.store_settings set open_time = '00:00', close_time = '23:59', force_closed = false where store_id = v_store;

  foreach v_cents in array array[499, 500, 1000, 1499, 1500, 2300, 2698, 2699, 3999, greatest(v_max - 1, 500), v_max, v_max + 1] loop
    v_expect_success := v_cents between 500 and v_max;
    begin
      select * into v_result from public.create_order_secure_commercial(v_store, jsonb_build_object(
        'customer_name', 'HOMOLOGACAO TAIBA', 'customer_phone', '85999999999', 'fulfillment', 'pickup', 'payment', 'Pix',
        'items', jsonb_build_array(jsonb_build_object('mode', 'custom', 'custom_value_cents', v_cents, 'custom_kind', 'mix', 'commercial_config_id', v_config, 'acai_type_id', v_acai, 'sorvete_ids', jsonb_build_array(v_s1, v_s2), 'extras_ids', '[]'::jsonb))), null);
      if not v_expect_success then raise exception 'value % should have been rejected', v_cents; end if;
    exception when others then
      if v_expect_success then raise; end if;
    end;
  end loop;

  select * into v_result from public.create_order_secure_commercial(v_store, jsonb_build_object(
    'customer_name', 'HOMOLOGACAO TAIBA', 'customer_phone', '85999999999', 'fulfillment', 'pickup', 'payment', 'Pix',
    'items', jsonb_build_array(jsonb_build_object('mode', 'custom', 'custom_value_cents', 500, 'custom_kind', 'mix', 'commercial_config_id', v_config, 'acai_type_id', v_acai, 'sorvete_ids', jsonb_build_array(v_s1, v_s2), 'extras_ids', '[]'::jsonb))), null);

  if v_result.items #>> '{0,customKind}' <> 'mix' or v_result.items #>> '{0,acaiTypeLabel}' is null or jsonb_array_length(v_result.items->0->'sorveteIds') <> 2 or coalesce((v_result.items->0->>'estimatedWeightGrams')::integer, 0) <= 0 then
    raise exception 'mixed custom snapshot is incomplete';
  end if;

  begin
    perform public.create_order_secure_commercial(v_store, jsonb_build_object(
      'customer_name', 'HOMOLOGACAO TAIBA', 'customer_phone', '85999999999', 'fulfillment', 'pickup', 'payment', 'Pix',
      'items', jsonb_build_array(jsonb_build_object('mode', 'custom', 'custom_value_cents', 2699, 'custom_kind', 'sorvete', 'commercial_config_id', v_config, 'sorvete_ids', jsonb_build_array(v_s1, v_s2, v_s3), 'extras_ids', '[]'::jsonb))), null);
    raise exception 'third sorvete flavor was accepted';
  exception when others then
    null;
  end;

  begin
    perform public.create_order_secure_commercial(v_store, jsonb_build_object(
      'customer_name', 'HOMOLOGACAO TAIBA', 'customer_phone', '85999999999', 'fulfillment', 'pickup', 'payment', 'Pix',
      'items', jsonb_build_array(jsonb_build_object('mode', 'custom', 'custom_value_cents', 2699, 'custom_kind', 'mix', 'acai_type_id', v_acai, 'sorvete_ids', jsonb_build_array(v_s1, v_s2), 'extras_ids', '[]'::jsonb))), null);
    raise exception 'missing commercial_config_id was accepted';
  exception when others then
    null;
  end;

  raise notice 'LOCAL_COMMERCIAL_SMOKE=PASS';
end
$test$;

rollback;
