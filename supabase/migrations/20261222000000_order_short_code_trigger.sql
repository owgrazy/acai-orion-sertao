begin;

create or replace function public.set_order_code()
returns trigger
language plpgsql security definer set search_path = ''
as $$
declare
  candidate text;
begin
  if new.order_code is null or pg_catalog.btrim(new.order_code) = '' then
    loop
      candidate := pg_catalog.upper(pg_catalog.substr(pg_catalog.encode(extensions.gen_random_bytes(4), 'hex'), 1, 6));
      exit when not exists (
        select 1 from public.orders o
        where o.store_id = new.store_id and o.order_code = candidate
      );
    end loop;
    new.order_code := candidate;
  end if;
  return new;
end;
$$;

drop trigger if exists orders_set_order_code on public.orders;
create trigger orders_set_order_code
before insert on public.orders
for each row execute function public.set_order_code();

create unique index if not exists orders_store_order_code_uq
  on public.orders (store_id, order_code)
  where order_code is not null;

do $backfill$
declare
  item record;
  candidate text;
begin
  for item in select id, store_id from public.orders where order_code is null loop
    loop
      candidate := pg_catalog.upper(pg_catalog.substr(pg_catalog.encode(extensions.gen_random_bytes(4), 'hex'), 1, 6));
      exit when not exists (select 1 from public.orders o where o.store_id = item.store_id and o.order_code = candidate);
    end loop;
    update public.orders set order_code = candidate where id = item.id;
  end loop;
end;
$backfill$;

revoke all on function public.set_order_code() from public, anon, authenticated;
grant execute on function public.set_order_code() to postgres, service_role;

commit;
