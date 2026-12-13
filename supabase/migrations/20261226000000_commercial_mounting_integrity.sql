begin;

-- Keep the already-tested commercial implementation intact, but place a
-- server-side validation boundary in front of it.  The wrapper is deliberately
-- idempotent so a later application does not rename the function twice.
do $rename$
begin
  if to_regprocedure('public.create_order_secure_commercial(uuid,jsonb,text)') is not null
     and to_regprocedure('public.create_order_secure_commercial_legacy(uuid,jsonb,text)') is null then
    alter function public.create_order_secure_commercial(uuid, jsonb, text)
      rename to create_order_secure_commercial_legacy;
  end if;
end
$rename$;

create or replace function public.create_order_secure_commercial(
  p_store_id uuid,
  p_order jsonb,
  p_idempotency_key text default null
)
returns table(
  id uuid,
  tracking_code text,
  order_code text,
  items jsonb,
  items_total numeric,
  delivery_fee numeric,
  total_final numeric
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_item jsonb;
  v_mode text;
begin
  if jsonb_typeof(p_order) <> 'object'
     or jsonb_typeof(p_order->'items') <> 'array'
     or jsonb_array_length(coalesce(p_order->'items', '[]'::jsonb)) < 1 then
    raise exception 'items required' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_order->'items') loop
    v_mode := coalesce(v_item->>'mode', '');

    if v_mode = 'custom'
       and nullif(v_item->>'size_id', '') is not null then
      raise exception 'custom mounting cannot include conventional size' using errcode = '22023';
    end if;

    if v_mode <> 'custom'
       and (
         nullif(v_item->>'custom_value_cents', '') is not null
         or nullif(v_item->>'custom_kind', '') is not null
         or nullif(v_item->>'commercial_config_id', '') is not null
       ) then
      raise exception 'conventional mounting cannot include custom commercial fields' using errcode = '22023';
    end if;
  end loop;

  return query
    select * from public.create_order_secure_commercial_legacy(
      p_store_id,
      p_order,
      p_idempotency_key
    );
end;
$function$;

revoke all on function public.create_order_secure_commercial_legacy(uuid, jsonb, text) from public, anon, authenticated;
revoke all on function public.create_order_secure_commercial(uuid, jsonb, text) from public;
grant execute on function public.create_order_secure_commercial(uuid, jsonb, text) to anon, authenticated;

commit;
