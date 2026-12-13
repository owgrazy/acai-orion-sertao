begin;

alter table public.profiles
  add column if not exists origin_store_id uuid references public.stores(id) on delete set null,
  add column if not exists preferred_store_id uuid references public.stores(id) on delete set null;

create index if not exists profiles_origin_store_idx on public.profiles(origin_store_id);
create index if not exists profiles_preferred_store_idx on public.profiles(preferred_store_id);

create or replace function public.handle_new_user()
returns trigger language plpgsql security definer set search_path = ''
as $function$
declare
  v_origin_store_id uuid;
begin
  select s.id into v_origin_store_id
  from public.stores s
  where s.slug = pg_catalog.lower(pg_catalog.btrim(new.raw_user_meta_data->>'origin_store_slug'))
    and s.is_active;

  insert into public.profiles (id, name, full_name, phone, role, origin_store_id)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', pg_catalog.split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'full_name', pg_catalog.split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'phone',
    'customer',
    v_origin_store_id
  ) on conflict (id) do nothing;
  return new;
end;
$function$;

revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to postgres, service_role;

create or replace function public.set_preferred_store(p_store_id uuid default null)
returns boolean language plpgsql security definer set search_path = ''
as $function$
begin
  if (select auth.uid()) is null then raise exception 'authentication required' using errcode = '42501'; end if;
  if p_store_id is not null and not exists (select 1 from public.stores s where s.id = p_store_id and s.is_active) then
    raise exception 'store not available' using errcode = '22023';
  end if;
  update public.profiles set preferred_store_id = p_store_id where id = (select auth.uid());
  return found;
end;
$function$;

revoke all on function public.set_preferred_store(uuid) from public, anon;
grant execute on function public.set_preferred_store(uuid) to authenticated;

commit;
