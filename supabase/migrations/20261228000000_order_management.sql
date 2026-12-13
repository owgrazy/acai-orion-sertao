begin;

-- Order operations remain disabled by default. Existing store settings and
-- orders are not rewritten by this migration.
alter table public.store_settings
  add column if not exists auto_close_enabled boolean not null default false,
  add column if not exists auto_close_after_hours integer not null default 5;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.store_settings'::regclass
      and conname = 'store_settings_auto_close_after_hours_check'
  ) then
    alter table public.store_settings
      add constraint store_settings_auto_close_after_hours_check
      check (auto_close_after_hours between 1 and 168);
  end if;
end
$$;

-- Keep both historical constraint names for compatibility while accepting the
-- explicit automatic-closure status.
alter table public.orders drop constraint if exists orders_status_check;
alter table public.orders drop constraint if exists orders_status_valid;
alter table public.orders add constraint orders_status_check check (
  status = any (array[
    'novo','confirmado','preparando','pronto','saiu_para_entrega',
    'entregue','encerrado_automaticamente','cancelado'
  ]::text[])
);
alter table public.orders add constraint orders_status_valid check (
  status = any (array[
    'novo','confirmado','preparando','pronto','saiu_para_entrega',
    'entregue','encerrado_automaticamente','cancelado'
  ]::text[])
);

create table if not exists public.order_status_history (
  id uuid primary key default gen_random_uuid(),
  order_id uuid not null references public.orders(id) on delete cascade,
  store_id uuid not null references public.stores(id) on delete cascade,
  previous_status text,
  new_status text not null,
  changed_at timestamptz not null default now(),
  changed_by uuid references auth.users(id) on delete set null,
  source text not null default 'manual' check (source in ('manual', 'automatic')),
  reason text
);

create index if not exists order_status_history_order_idx
  on public.order_status_history(order_id, changed_at desc);
create index if not exists order_status_history_store_idx
  on public.order_status_history(store_id, changed_at desc);
create index if not exists orders_status_activity_idx
  on public.orders(store_id, status, status_updated_at);

alter table public.order_status_history enable row level security;
drop policy if exists order_status_history_admin_select on public.order_status_history;
create policy order_status_history_admin_select on public.order_status_history
  for select to authenticated
  using ((select public.is_admin_for_store(store_id)));
revoke all on public.order_status_history from public, anon;
grant select on public.order_status_history to authenticated;

create or replace function public.set_order_status_updated_at()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.status is distinct from old.status then
    if new.status = 'encerrado_automaticamente'
       and coalesce(nullif(pg_catalog.current_setting('orion.order_status_source', true), ''), 'manual') <> 'automatic' then
      raise exception 'automatic closure status is reserved for the system' using errcode = '42501';
    end if;
    new.status_updated_at := pg_catalog.now();
  end if;
  return new;
end;
$function$;

revoke all on function public.set_order_status_updated_at() from public, anon, authenticated;
grant execute on function public.set_order_status_updated_at() to postgres, service_role;
drop trigger if exists orders_set_status_updated_at on public.orders;
create trigger orders_set_status_updated_at
before update of status on public.orders
for each row execute function public.set_order_status_updated_at();

create or replace function public.audit_order_status_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_source text := coalesce(nullif(pg_catalog.current_setting('orion.order_status_source', true), ''), 'manual');
begin
  if new.status is not distinct from old.status then
    return new;
  end if;
  if v_source not in ('manual', 'automatic') then
    v_source := 'manual';
  end if;
  insert into public.order_status_history (
    order_id, store_id, previous_status, new_status, changed_at, changed_by, source
  ) values (
    new.id, new.store_id, old.status, new.status, pg_catalog.now(), auth.uid(), v_source
  );
  return new;
end;
$function$;

revoke all on function public.audit_order_status_change() from public, anon, authenticated;
grant execute on function public.audit_order_status_change() to postgres, service_role;
drop trigger if exists orders_audit_status_change on public.orders;
create trigger orders_audit_status_change
after update of status on public.orders
for each row execute function public.audit_order_status_change();

create or replace function public.bulk_conclude_orders(p_store_id uuid, p_order_ids uuid[])
returns integer
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_count integer;
begin
  if p_store_id is null or p_order_ids is null or cardinality(p_order_ids) = 0 then
    raise exception 'invalid bulk order input' using errcode = '22023';
  end if;
  if not coalesce((select public.is_admin_for_store(p_store_id)), false) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  update public.orders
     set status = 'entregue'
   where id = any(p_order_ids)
     and store_id = p_store_id
     and status in ('novo','confirmado','preparando','pronto','saiu_para_entrega');
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.bulk_conclude_orders(uuid, uuid[]) from public, anon;
grant execute on function public.bulk_conclude_orders(uuid, uuid[]) to authenticated;

-- Called by a trusted server scheduler (Supabase Cron/pg_cron or an
-- equivalent server job). It respects each unit's opt-in setting and only
-- considers operationally active statuses, so installing this migration never
-- closes historical orders.
create or replace function public.close_stale_orders()
returns integer
language plpgsql
security definer
set search_path = ''
as $function$
declare
  v_count integer;
begin
  perform pg_catalog.set_config('orion.order_status_source', 'automatic', true);
  update public.orders o
     set status = 'encerrado_automaticamente'
    from public.store_settings ss
   where o.store_id = ss.store_id
     and ss.auto_close_enabled
     and o.status in ('novo','confirmado','preparando','pronto','saiu_para_entrega')
     and o.status_updated_at <= pg_catalog.now() - (ss.auto_close_after_hours * interval '1 hour');
  get diagnostics v_count = row_count;
  return v_count;
end;
$function$;

revoke all on function public.close_stale_orders() from public, anon, authenticated;
grant execute on function public.close_stale_orders() to postgres, service_role;

commit;

-- Scheduling is intentionally not created here: Supabase Cron/pg_cron must be
-- enabled and scheduled explicitly in the target project. The function above
-- is safe to invoke periodically and is idempotent.
