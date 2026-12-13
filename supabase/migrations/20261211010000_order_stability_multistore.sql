begin;

-- Idempotency is explicit and optional during the compatibility window.
-- There is intentionally no default: callers must choose and persist a key.
alter table public.orders add column if not exists idempotency_key text;
alter table public.orders add column if not exists idempotency_fingerprint text;
create unique index if not exists orders_store_idempotency_key_uq
  on public.orders(store_id, idempotency_key)
  where idempotency_key is not null;

do $$
begin
  if to_regprocedure('public.set_order_code()') is not null then
    alter function public.set_order_code() set search_path = '';
  end if;
  if to_regprocedure('public.set_status_updated_at()') is not null then
    alter function public.set_status_updated_at() set search_path = '';
    revoke all on function public.set_status_updated_at() from public, anon, authenticated;
    grant execute on function public.set_status_updated_at() to postgres, service_role;
  end if;
end
$$;

create or replace function public.create_order_secure_for_store(
  p_store_id uuid,
  p_order jsonb,
  p_idempotency_key text default null
)
returns table (
  id uuid, tracking_code text, order_code text, items jsonb,
  items_total numeric, delivery_fee numeric, total_final numeric
)
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_item jsonb;
  v_snapshot jsonb := '[]'::jsonb;
  v_product public.products%rowtype;
  v_size public.products%rowtype;
  v_acai public.products%rowtype;
  v_area public.delivery_areas%rowtype;
  v_store public.store_settings%rowtype;
  v_order public.orders%rowtype;
  v_existing public.orders%rowtype;
  v_extras jsonb;
  v_sorvetes jsonb;
  v_extra_count integer;
  v_item_total numeric;
  v_items_total numeric := 0;
  v_delivery_fee numeric := 0;
  v_tracking text;
  v_store_timezone text;
  v_key text := nullif(pg_catalog.btrim(p_idempotency_key), '');
  v_fingerprint text := md5(coalesce(p_order, '{}'::jsonb)::text);
  v_fulfillment text := p_order->>'fulfillment';
  v_payment text := p_order->>'payment';
begin
  if p_store_id is null or not exists (
   select 1 from public.stores s where s.id = p_store_id and s.is_active and s.public_ordering_enabled
  ) then
    raise exception 'invalid store' using errcode = '22023';
  end if;

  if v_key is not null and (length(v_key) not between 16 and 128 or v_key !~ '^[A-Za-z0-9._:-]+$') then
    raise exception 'invalid idempotency key' using errcode = '22023';
  end if;

  if v_key is not null then
    select * into v_existing
    from public.orders
    where store_id = p_store_id and idempotency_key = v_key
    for update;
    if found then
      if v_existing.idempotency_fingerprint is distinct from v_fingerprint then
        raise exception 'idempotency key reused with different payload' using errcode = '22023';
      end if;
      return query select v_existing.id, v_existing.tracking_code, v_existing.order_code,
        v_existing.items, v_existing.items_total, v_existing.delivery_fee, v_existing.total_final;
      return;
    end if;
  end if;

  if jsonb_typeof(p_order) <> 'object'
     or jsonb_typeof(p_order->'items') <> 'array'
     or jsonb_array_length(p_order->'items') not between 1 and 100 then
    raise exception 'invalid order' using errcode = '22023';
  end if;
  if v_fulfillment not in ('delivery', 'pickup') or v_payment not in ('Pix', 'Cartão', 'Dinheiro') then
    raise exception 'invalid order options' using errcode = '22023';
  end if;
  if length(trim(p_order->>'customer_name')) not between 1 and 120
     or (p_order->>'customer_phone') !~ '^[0-9]{10,20}$' then
    raise exception 'invalid customer' using errcode = '22023';
  end if;

  select timezone into v_store_timezone
   from public.stores s where s.id = p_store_id and s.is_active and s.public_ordering_enabled;

  select * into v_store
  from public.store_settings s
  where s.store_id = p_store_id
  order by s.id limit 1;
  if found and (
    v_store.force_closed = true
    or not case
      when v_store.open_time::time = v_store.close_time::time then true
      when v_store.open_time::time < v_store.close_time::time then
        (pg_catalog.timezone(v_store_timezone, pg_catalog.now()))::time between v_store.open_time::time and v_store.close_time::time
      else
        (pg_catalog.timezone(v_store_timezone, pg_catalog.now()))::time >= v_store.open_time::time
        or (pg_catalog.timezone(v_store_timezone, pg_catalog.now()))::time <= v_store.close_time::time
    end
  ) then
    raise exception 'store is closed' using errcode = 'P0001';
  end if;

  if v_fulfillment = 'delivery' then
    select * into v_area
    from public.delivery_areas a
    where a.id = (p_order->>'delivery_area_id')::uuid
      and a.store_id = p_store_id and a.is_active = true;
    if not found or nullif(trim(p_order->>'address'), '') is null or length(p_order->>'address') > 500 then
      raise exception 'invalid delivery' using errcode = '22023';
    end if;
    v_delivery_fee := v_area.fee;
  elsif nullif(p_order->>'delivery_area_id', '') is not null
     or nullif(trim(coalesce(p_order->>'address', '')), '') is not null then
    raise exception 'pickup cannot contain delivery fields' using errcode = '22023';
  end if;

  for v_item in select value from jsonb_array_elements(p_order->'items') loop
    v_item_total := 0;
    if v_item->>'mode' = 'milkshake' then
      select * into v_product from public.products p
      where p.id = (v_item->>'ready_product_id')::uuid
        and p.store_id = p_store_id
        and p.type in ('milkshake', 'bebida', 'outro', 'combo')
        and p.is_available = true and p.price is not null;
      if not found then raise exception 'invalid product' using errcode = '22023'; end if;
      v_item_total := v_product.price;
      v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object(
        'id', replace(pg_catalog.gen_random_uuid()::text, '-', ''), 'mode', 'milkshake',
        'readyProductType', v_product.type, 'milkshakeFlavorId', v_product.id,
        'milkshakeFlavorLabel', v_product.name,
        'sizeLabel', case when v_product.size_ml is null then '' else v_product.size_ml || 'ml' end,
        'price', v_product.price,
        'createdAt', floor(extract(epoch from pg_catalog.clock_timestamp()) * 1000)
      ));
    elsif v_item->>'mode' in ('acai', 'sorvete', 'mix') then
      select * into v_size from public.products p
      where p.id = (v_item->>'size_id')::uuid and p.store_id = p_store_id
        and p.type = 'size' and p.is_available = true and p.price is not null;
      if not found then raise exception 'invalid size' using errcode = '22023'; end if;
      if v_item->>'mode' in ('acai', 'mix') then
        select * into v_acai from public.products p
        where p.id = (v_item->>'acai_type_id')::uuid and p.store_id = p_store_id
          and p.type = 'acai_type' and p.is_available = true;
        if not found then raise exception 'invalid acai' using errcode = '22023'; end if;
      else
        v_acai := null;
      end if;

      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb), count(*)
      into v_sorvetes, v_extra_count
      from public.products p
      where p.store_id = p_store_id
        and p.id in (select value::uuid from jsonb_array_elements_text(coalesce(v_item->'sorvete_ids', '[]'::jsonb)))
        and p.type = 'sorvete_flavor' and p.is_available = true;
      if v_extra_count <> jsonb_array_length(coalesce(v_item->'sorvete_ids', '[]'::jsonb))
         or (v_item->>'mode' in ('sorvete','mix') and v_extra_count not between 1 and 3)
         or (v_item->>'mode' = 'acai' and v_extra_count <> 0) then
        raise exception 'invalid flavors' using errcode = '22023';
      end if;

      select coalesce(jsonb_agg(jsonb_build_object('id', p.id, 'name', p.name) order by p.name), '[]'::jsonb), count(*)
      into v_extras, v_extra_count
      from public.products p
      where p.store_id = p_store_id
        and p.id in (select value::uuid from jsonb_array_elements_text(coalesce(v_item->'extras_ids', '[]'::jsonb)))
        and p.type = 'extra' and p.is_available = true;
      if v_extra_count <> jsonb_array_length(coalesce(v_item->'extras_ids', '[]'::jsonb)) then
        raise exception 'invalid extras' using errcode = '22023';
      end if;

      v_item_total := v_size.price + greatest(v_extra_count - coalesce(v_size.extras_limit, 0), 0) * 2;
      v_snapshot := v_snapshot || jsonb_build_array(jsonb_build_object(
        'id', replace(pg_catalog.gen_random_uuid()::text, '-', ''), 'mode', v_item->>'mode',
        'sizeId', v_size.id, 'sizeLabel', v_size.size_ml || 'ml', 'price', v_size.price,
        'acaiTypeId', v_acai.id, 'acaiTypeLabel', v_acai.name,
        'sorveteIds', coalesce((select jsonb_agg(x->'id') from jsonb_array_elements(v_sorvetes) x), '[]'::jsonb),
        'sorveteLabels', coalesce((select jsonb_agg(x->'name') from jsonb_array_elements(v_sorvetes) x), '[]'::jsonb),
        'extrasIds', coalesce((select jsonb_agg(x->'id') from jsonb_array_elements(v_extras) x), '[]'::jsonb),
        'extrasLabels', coalesce((select jsonb_agg(x->'name') from jsonb_array_elements(v_extras) x), '[]'::jsonb),
        'paidExtrasCount', greatest(v_extra_count - coalesce(v_size.extras_limit, 0), 0),
        'paidExtrasUnitPrice', 2,
        'createdAt', floor(extract(epoch from pg_catalog.clock_timestamp()) * 1000)
      ));
    else
      raise exception 'invalid item mode' using errcode = '22023';
    end if;
    v_items_total := v_items_total + v_item_total;
  end loop;

  loop
    v_tracking := replace(pg_catalog.gen_random_uuid()::text, '-', '');
    exit when not exists (select 1 from public.orders o where o.tracking_code = v_tracking);
  end loop;

  if v_key is null then
    insert into public.orders (
      store_id, user_id, customer_name, customer_phone, fulfillment, bairro_name, delivery_fee,
      address, payment, change_for, items_total, total_final, items, status, tracking_code,
      idempotency_key, idempotency_fingerprint
    ) values (
      p_store_id, (select auth.uid()), trim(p_order->>'customer_name'), p_order->>'customer_phone', v_fulfillment,
      case when v_fulfillment = 'delivery' then v_area.name else null end, v_delivery_fee,
      case when v_fulfillment = 'delivery' then trim(p_order->>'address') else null end, v_payment,
      case when v_payment = 'Dinheiro' then nullif(trim(p_order->>'change_for'), '') else null end,
      v_items_total, v_items_total + v_delivery_fee, v_snapshot, 'novo', v_tracking, null, null
    ) returning * into v_order;
  else
    insert into public.orders (
      store_id, user_id, customer_name, customer_phone, fulfillment, bairro_name, delivery_fee,
      address, payment, change_for, items_total, total_final, items, status, tracking_code,
      idempotency_key, idempotency_fingerprint
    ) values (
      p_store_id, (select auth.uid()), trim(p_order->>'customer_name'), p_order->>'customer_phone', v_fulfillment,
      case when v_fulfillment = 'delivery' then v_area.name else null end, v_delivery_fee,
      case when v_fulfillment = 'delivery' then trim(p_order->>'address') else null end, v_payment,
      case when v_payment = 'Dinheiro' then nullif(trim(p_order->>'change_for'), '') else null end,
      v_items_total, v_items_total + v_delivery_fee, v_snapshot, 'novo', v_tracking,
      v_key, v_fingerprint
    ) on conflict (store_id, idempotency_key) where idempotency_key is not null do nothing
    returning * into v_order;

    if v_order.id is null then
      select * into v_order from public.orders
      where store_id = p_store_id and idempotency_key = v_key
      for update;
      if v_order.idempotency_fingerprint is distinct from v_fingerprint then
        raise exception 'idempotency key reused with different payload' using errcode = '22023';
      end if;
    end if;
  end if;

  return query select v_order.id, v_order.tracking_code, v_order.order_code, v_order.items,
    v_order.items_total, v_order.delivery_fee, v_order.total_final;
end;
$function$;

create or replace function public.create_order_secure(p_order jsonb, p_idempotency_key text)
returns table (
  id uuid, tracking_code text, order_code text, items jsonb,
  items_total numeric, delivery_fee numeric, total_final numeric
)
language sql
security definer
set search_path = ''
as $$
  select * from public.create_order_secure_for_store(public.legacy_store_id(), p_order, p_idempotency_key);
$$;

create or replace function public.create_order_secure(p_order jsonb)
returns table (
  id uuid, tracking_code text, order_code text, items jsonb,
  items_total numeric, delivery_fee numeric, total_final numeric
)
language sql
security definer
set search_path = ''
as $$
  select * from public.create_order_secure_for_store(public.legacy_store_id(), p_order, null);
$$;

revoke all on function public.create_order_secure_for_store(uuid, jsonb, text) from public;
grant execute on function public.create_order_secure_for_store(uuid, jsonb, text) to anon, authenticated;
revoke all on function public.create_order_secure(jsonb, text) from public;
grant execute on function public.create_order_secure(jsonb, text) to anon, authenticated;
revoke all on function public.create_order_secure(jsonb) from public;
grant execute on function public.create_order_secure(jsonb) to anon, authenticated;

create or replace function public.get_order_by_code(p_id uuid, p_code text, p_store_slug text)
returns table (
  id uuid, order_code text, created_at timestamptz, fulfillment text,
  status text, status_updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select o.id, o.order_code::text, o.created_at, o.fulfillment::text,
    o.status, o.status_updated_at
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.id = p_id
    and o.tracking_code = p_code
    and s.slug = lower(trim(p_store_slug))
    and s.is_active
    and length(p_code) between 6 and 128
  limit 1;
$$;

create or replace function public.get_order_by_code(p_id uuid, p_code text)
returns table (
  id uuid, order_code text, created_at timestamptz, fulfillment text,
  status text, status_updated_at timestamptz
)
language sql
stable
security definer
set search_path = ''
as $$
  select * from public.get_order_by_code(p_id, p_code, 'sertao');
$$;

revoke all on function public.get_order_by_code(uuid, text, text) from public;
grant execute on function public.get_order_by_code(uuid, text, text) to anon, authenticated;
revoke all on function public.get_order_by_code(uuid, text) from public;
grant execute on function public.get_order_by_code(uuid, text) to anon, authenticated;

commit;
