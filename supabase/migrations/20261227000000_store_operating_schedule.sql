begin;

-- Weekly operating hours are stored per unit. weekday follows PostgreSQL's
-- convention: 0 = Sunday through 6 = Saturday.
create table if not exists public.store_operating_hours (
  store_id uuid not null references public.stores(id) on delete cascade,
  weekday smallint not null check (weekday between 0 and 6),
  is_enabled boolean not null default true,
  open_time time not null,
  close_time time not null,
  primary key (store_id, weekday)
);

create table if not exists public.store_schedule_exceptions (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  exception_date date not null,
  is_closed boolean not null default false,
  open_time time,
  close_time time,
  reason text,
  unique (store_id, exception_date),
  check (is_closed or (open_time is not null and close_time is not null))
);

alter table public.store_settings add column if not exists temporary_closed_until timestamptz;
alter table public.store_settings add column if not exists temporary_close_reason text;

create index if not exists store_operating_hours_lookup_idx
  on public.store_operating_hours(store_id, weekday, is_enabled);
create index if not exists store_schedule_exceptions_lookup_idx
  on public.store_schedule_exceptions(store_id, exception_date);

-- Existing units inherit the effective legacy hours without changing any
-- commercial data. The rows are only created when missing.
insert into public.store_operating_hours (store_id, weekday, is_enabled, open_time, close_time)
select ss.store_id, days.weekday, true, ss.open_time::time, ss.close_time::time
from public.store_settings ss
cross join generate_series(0, 6) as days(weekday)
where ss.store_id is not null
on conflict (store_id, weekday) do nothing;

create or replace function public.seed_store_operating_hours()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.store_id is null then
    return new;
  end if;
  insert into public.store_operating_hours (store_id, weekday, is_enabled, open_time, close_time)
  select new.store_id, days.weekday, false, new.open_time::time, new.close_time::time
  from generate_series(0, 6) as days(weekday)
  on conflict (store_id, weekday) do nothing;
  return new;
end;
$function$;

drop trigger if exists store_settings_seed_operating_hours on public.store_settings;
create trigger store_settings_seed_operating_hours
after insert on public.store_settings
for each row execute function public.seed_store_operating_hours();

alter table public.store_operating_hours enable row level security;
alter table public.store_schedule_exceptions enable row level security;
drop policy if exists store_operating_hours_public_read on public.store_operating_hours;
drop policy if exists store_operating_hours_admin_all on public.store_operating_hours;
drop policy if exists store_schedule_exceptions_public_read on public.store_schedule_exceptions;
drop policy if exists store_schedule_exceptions_admin_all on public.store_schedule_exceptions;
create policy store_operating_hours_public_read on public.store_operating_hours
  for select to anon, authenticated using (
    exists (select 1 from public.stores s where s.id = store_id and s.is_active and s.public_ordering_enabled)
  );
create policy store_operating_hours_admin_all on public.store_operating_hours
  for all to authenticated using ((select public.is_admin_for_store(store_id)))
  with check ((select public.is_admin_for_store(store_id)));
create policy store_schedule_exceptions_public_read on public.store_schedule_exceptions
  for select to anon, authenticated using (
    exists (select 1 from public.stores s where s.id = store_id and s.is_active and s.public_ordering_enabled)
  );
create policy store_schedule_exceptions_admin_all on public.store_schedule_exceptions
  for all to authenticated using ((select public.is_admin_for_store(store_id)))
  with check ((select public.is_admin_for_store(store_id)));
grant select on public.store_operating_hours, public.store_schedule_exceptions to anon, authenticated;
grant insert, update, delete on public.store_operating_hours, public.store_schedule_exceptions to authenticated;

create or replace function public.get_store_operating_state(
  p_store_id uuid,
  p_at timestamptz default pg_catalog.now()
)
returns table (
  is_open boolean,
  status text,
  status_message text,
  open_time text,
  close_time text,
  next_open_at timestamptz
)
language plpgsql
stable
security definer
set search_path = ''
as $function$
declare
  v_timezone text;
  v_active boolean;
  v_public boolean;
  v_force_closed boolean;
  v_closed_until timestamptz;
  v_reason text;
  v_local timestamp;
  v_date date;
  v_time time;
  v_dow integer;
  v_enabled boolean;
  v_open time;
  v_close time;
  v_exception boolean := false;
  v_previous_enabled boolean;
  v_previous_open time;
  v_previous_close time;
  v_candidate_date date;
  v_candidate_open time;
  v_candidate_close time;
  v_candidate_enabled boolean;
  v_candidate_closed boolean;
  v_candidate timestamptz;
  v_next timestamptz;
  v_i integer;
begin
  select s.timezone, s.is_active, s.public_ordering_enabled,
         coalesce(ss.force_closed, false), ss.temporary_closed_until,
         ss.temporary_close_reason
    into v_timezone, v_active, v_public, v_force_closed, v_closed_until, v_reason
  from public.stores s
  left join public.store_settings ss on ss.store_id = s.id
  where s.id = p_store_id;

  if not found or not coalesce(v_active, false) or not coalesce(v_public, false) then
    return query select false, 'unavailable', 'Pedidos indisponíveis no momento.', null::text, null::text, null::timestamptz;
    return;
  end if;
  if v_force_closed or (v_closed_until is not null and v_closed_until > p_at) then
    return query select false, 'temporary', coalesce(nullif(v_reason, ''), 'Fechado temporariamente.'), null::text, null::text, null::timestamptz;
    return;
  end if;

  v_local := pg_catalog.timezone(coalesce(v_timezone, 'America/Fortaleza'), p_at);
  v_date := v_local::date;
  v_time := v_local::time;
  v_dow := extract(dow from v_date)::integer;

  select e.is_closed, e.open_time, e.close_time, true
    into v_candidate_closed, v_open, v_close, v_exception
  from public.store_schedule_exceptions e
  where e.store_id = p_store_id and e.exception_date = v_date;
  if not found then
    v_exception := false;
    select h.is_enabled, h.open_time, h.close_time
      into v_enabled, v_open, v_close
    from public.store_operating_hours h
    where h.store_id = p_store_id and h.weekday = v_dow;
    v_candidate_closed := not coalesce(v_enabled, false);
  else
    v_enabled := not coalesce(v_candidate_closed, false);
  end if;

  if coalesce(v_enabled, false) and v_open is not null and v_close is not null then
    if v_open = v_close then
      v_candidate_closed := false;
    elsif v_open < v_close then
      v_candidate_closed := not (v_time >= v_open and v_time <= v_close);
    else
      v_candidate_closed := not (v_time >= v_open or v_time <= v_close);
    end if;
  end if;

  -- An overnight interval belongs to the previous day after midnight.
  if v_candidate_closed and not v_exception then
    select h.is_enabled, h.open_time, h.close_time
      into v_previous_enabled, v_previous_open, v_previous_close
    from public.store_operating_hours h
    where h.store_id = p_store_id and h.weekday = ((v_dow + 6) % 7);
    if coalesce(v_previous_enabled, false) and v_previous_open > v_previous_close
       and v_time <= v_previous_close then
      v_candidate_closed := false;
      v_open := v_previous_open;
      v_close := v_previous_close;
    end if;
  end if;

  if not v_candidate_closed then
    return query select true, 'open',
      'Aberto agora. Pedidos disponíveis até ' || to_char(v_close, 'HH24:MI') || '.',
      to_char(v_open, 'HH24:MI'), to_char(v_close, 'HH24:MI'), null::timestamptz;
    return;
  end if;

  for v_i in 0..7 loop
    v_candidate_date := v_date + v_i;
    v_candidate_closed := false;
    select e.is_closed, e.open_time, e.close_time, true
      into v_candidate_closed, v_candidate_open, v_candidate_close, v_exception
    from public.store_schedule_exceptions e
    where e.store_id = p_store_id and e.exception_date = v_candidate_date;
    if not found then
      v_exception := false;
      select h.is_enabled, h.open_time, h.close_time
        into v_candidate_enabled, v_candidate_open, v_candidate_close
      from public.store_operating_hours h
      where h.store_id = p_store_id and h.weekday = extract(dow from v_candidate_date)::integer;
      v_candidate_closed := not coalesce(v_candidate_enabled, false);
    end if;
    if not v_candidate_closed and v_candidate_open is not null then
      v_candidate := ((v_candidate_date + v_candidate_open)::timestamp at time zone (coalesce(v_timezone, 'America/Fortaleza')));
      if v_candidate > p_at then
        v_next := v_candidate;
        v_open := v_candidate_open;
        v_close := v_candidate_close;
        exit;
      end if;
    end if;
  end loop;

  if v_next is null then
    return query select false, 'closed', 'Fechado agora. Não há próxima abertura configurada.', to_char(v_open, 'HH24:MI'), to_char(v_close, 'HH24:MI'), null::timestamptz;
  elsif (v_next at time zone (coalesce(v_timezone, 'America/Fortaleza')))::date = v_date then
    return query select false, 'closed', 'Fechado agora. Abrimos hoje às ' || to_char(v_next at time zone (coalesce(v_timezone, 'America/Fortaleza')), 'HH24:MI') || '.', to_char(v_open, 'HH24:MI'), to_char(v_close, 'HH24:MI'), v_next;
  elsif (v_next at time zone (coalesce(v_timezone, 'America/Fortaleza')))::date = v_date + 1 then
    return query select false, 'closed', 'Fechado agora. Abrimos amanhã às ' || to_char(v_next at time zone (coalesce(v_timezone, 'America/Fortaleza')), 'HH24:MI') || '.', to_char(v_open, 'HH24:MI'), to_char(v_close, 'HH24:MI'), v_next;
  else
    return query select false, 'closed', 'Fechado agora. Abrimos em ' || to_char(v_next at time zone (coalesce(v_timezone, 'America/Fortaleza')), 'DD/MM') || ' às ' || to_char(v_next at time zone (coalesce(v_timezone, 'America/Fortaleza')), 'HH24:MI') || '.', to_char(v_open, 'HH24:MI'), to_char(v_close, 'HH24:MI'), v_next;
  end if;
end;
$function$;

create or replace function public.is_store_open_for_order(p_store_id uuid, p_at timestamptz default pg_catalog.now())
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select s.is_open from public.get_store_operating_state(p_store_id, p_at) s), false);
$$;
revoke all on function public.get_store_operating_state(uuid, timestamptz) from public;
grant execute on function public.get_store_operating_state(uuid, timestamptz) to anon, authenticated;
revoke all on function public.is_store_open_for_order(uuid, timestamptz) from public;
grant execute on function public.is_store_open_for_order(uuid, timestamptz) to anon, authenticated;

drop function if exists public.get_store_profile_public(text);
create function public.get_store_profile_public(p_slug text)
returns table (
  id uuid, slug text, name text, short_description text, cover_image_url text,
  address text, address_street text, address_number text, address_neighborhood text,
  address_city text, address_complement text, address_reference text, maps_url text,
  whatsapp text, timezone text, open_time text, close_time text, force_closed boolean,
  is_active boolean, public_ordering_enabled boolean, is_open boolean,
  status text, status_message text, next_open_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select s.id, s.slug, s.name, s.short_description, s.cover_image_url,
    s.address, s.address_street, s.address_number, s.address_neighborhood,
    s.address_city, s.address_complement, s.address_reference, s.maps_url,
    s.whatsapp, s.timezone, state.open_time, state.close_time,
    coalesce(ss.force_closed, false), s.is_active, s.public_ordering_enabled,
    state.is_open, state.status, state.status_message, state.next_open_at
  from public.stores s
  left join public.store_settings ss on ss.store_id = s.id
  cross join lateral public.get_store_operating_state(s.id, pg_catalog.now()) state
  where s.slug = pg_catalog.lower(pg_catalog.btrim(p_slug)) and s.is_active;
$$;
revoke all on function public.get_store_profile_public(text) from public;
grant execute on function public.get_store_profile_public(text) to anon, authenticated;

drop function if exists public.get_store_settings_public(text);
create function public.get_store_settings_public(p_slug text)
returns table (open_time text, close_time text, force_closed boolean, timezone text)
language sql stable security definer set search_path = ''
as $$
  select state.open_time, state.close_time, coalesce(ss.force_closed, false), s.timezone
  from public.stores s
  left join public.store_settings ss on ss.store_id = s.id
  cross join lateral public.get_store_operating_state(s.id, pg_catalog.now()) state
  where s.slug = pg_catalog.lower(pg_catalog.btrim(p_slug)) and s.is_active;
$$;
revoke all on function public.get_store_settings_public(text) from public;
grant execute on function public.get_store_settings_public(text) to anon, authenticated;

create or replace function public.save_store_schedule(
  p_store_id uuid,
  p_weekly jsonb,
  p_exceptions jsonb,
  p_temporary_closed_until timestamptz default null,
  p_temporary_close_reason text default null,
  p_force_closed boolean default false
)
returns void
language plpgsql
security invoker
set search_path = ''
as $function$
declare
  v_day jsonb;
  v_exception jsonb;
  v_weekday integer;
  v_seen integer[] := '{}';
  v_reason text := nullif(pg_catalog.left(pg_catalog.btrim(coalesce(p_temporary_close_reason, '')), 300), '');
begin
  if not public.is_admin_for_store(p_store_id) then
    raise exception 'not authorized' using errcode = '42501';
  end if;
  if jsonb_typeof(p_weekly) <> 'array' or jsonb_array_length(p_weekly) <> 7 then
    raise exception 'weekly schedule must contain seven days' using errcode = '22023';
  end if;
  for v_day in select value from jsonb_array_elements(p_weekly) loop
    v_weekday := (v_day->>'weekday')::integer;
    if v_weekday < 0 or v_weekday > 6 or v_weekday = any(v_seen) then
      raise exception 'invalid weekday' using errcode = '22023';
    end if;
    v_seen := array_append(v_seen, v_weekday);
    if coalesce((v_day->>'is_enabled')::boolean, false)
       and ((v_day->>'open_time') !~ '^[0-2][0-9]:[0-5][0-9]$' or (v_day->>'close_time') !~ '^[0-2][0-9]:[0-5][0-9]$') then
      raise exception 'invalid operating time' using errcode = '22023';
    end if;
    insert into public.store_operating_hours(store_id, weekday, is_enabled, open_time, close_time)
    values (p_store_id, v_weekday, coalesce((v_day->>'is_enabled')::boolean, false),
      coalesce((v_day->>'open_time')::time, time '00:00'), coalesce((v_day->>'close_time')::time, time '00:00'))
    on conflict (store_id, weekday) do update set is_enabled = excluded.is_enabled,
      open_time = excluded.open_time, close_time = excluded.close_time;
  end loop;
  delete from public.store_schedule_exceptions where store_id = p_store_id;
  if jsonb_typeof(coalesce(p_exceptions, '[]'::jsonb)) = 'array' then
    for v_exception in select value from jsonb_array_elements(coalesce(p_exceptions, '[]'::jsonb)) loop
      if coalesce((v_exception->>'is_closed')::boolean, false) then
        insert into public.store_schedule_exceptions(store_id, exception_date, is_closed, reason)
        values (p_store_id, (v_exception->>'exception_date')::date, true, nullif(pg_catalog.left(pg_catalog.btrim(coalesce(v_exception->>'reason','')), 300), ''));
      else
        insert into public.store_schedule_exceptions(store_id, exception_date, is_closed, open_time, close_time, reason)
        values (p_store_id, (v_exception->>'exception_date')::date, false, (v_exception->>'open_time')::time, (v_exception->>'close_time')::time, nullif(pg_catalog.left(pg_catalog.btrim(coalesce(v_exception->>'reason','')), 300), ''));
      end if;
    end loop;
  end if;
  update public.store_settings
  set force_closed = coalesce(p_force_closed, false),
      temporary_closed_until = p_temporary_closed_until,
      temporary_close_reason = v_reason
  where store_id = p_store_id;
end;
$function$;
revoke all on function public.save_store_schedule(uuid, jsonb, jsonb, timestamptz, text, boolean) from public;
grant execute on function public.save_store_schedule(uuid, jsonb, jsonb, timestamptz, text, boolean) to authenticated;

-- Every order path, including direct RPC calls, passes through the same check.
create or replace function public.enforce_store_operating_schedule()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  if new.idempotency_key is not null and exists (
    select 1 from public.orders o where o.store_id = new.store_id and o.idempotency_key = new.idempotency_key
  ) then
    return new;
  end if;
  if not public.is_store_open_for_order(new.store_id, pg_catalog.now()) then
    raise exception 'store is closed' using errcode = 'P0001';
  end if;
  return new;
end;
$function$;
drop trigger if exists orders_enforce_store_operating_schedule on public.orders;
create trigger orders_enforce_store_operating_schedule
before insert on public.orders
for each row execute function public.enforce_store_operating_schedule();
revoke all on function public.enforce_store_operating_schedule() from public, anon, authenticated;

-- Replace only the legacy time block in the already deployed secure function;
-- all commercial validation and idempotency logic remains untouched.
do $block$
declare
  v_definition text;
  v_start integer;
  v_end integer;
begin
  select pg_catalog.pg_get_functiondef(p.oid) into v_definition
  from pg_catalog.pg_proc p
  join pg_catalog.pg_namespace n on n.oid = p.pronamespace
  where n.nspname = 'public' and p.proname = 'create_order_secure_for_store'
    and pg_catalog.pg_get_function_identity_arguments(p.oid) = 'p_store_id uuid, p_order jsonb, p_idempotency_key text';
  if v_definition is null then raise exception 'secure order function not found'; end if;
  v_start := pg_catalog.strpos(v_definition, '  if found and (');
  v_end := pg_catalog.strpos(v_definition, E'\n\n  if v_fulfillment = ');
  if v_start > 0 and v_end > v_start then
    v_definition := pg_catalog.left(v_definition, v_start - 1)
      || '  if not public.is_store_open_for_order(p_store_id, pg_catalog.now()) then' || E'\n'
      || '    raise exception ''store is closed'' using errcode = ''P0001'';' || E'\n'
      || '  end if;' || E'\n'
      || pg_catalog.substr(v_definition, v_end);
    execute v_definition;
  elsif pg_catalog.strpos(v_definition, 'public.is_store_open_for_order') > 0 then
    null;
  else
    raise exception 'secure order schedule block not found';
  end if;
end;
$block$;

commit;
