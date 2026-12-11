begin;

-- Multi-store foundation. Existing rows are assigned explicitly to Sertão;
-- no permanent DEFAULT is used, so future writes must provide a store_id.
create table if not exists public.stores (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  name text not null,
  timezone text not null default 'America/Fortaleza',
  is_active boolean not null default true,
  created_at timestamptz not null default now()
);

insert into public.stores (slug, name, timezone, is_active)
values ('sertao', 'Sertão', 'America/Fortaleza', true)
on conflict (slug) do nothing;

create table if not exists public.store_memberships (
  store_id uuid not null references public.stores(id) on delete cascade,
  profile_id uuid not null references public.profiles(id) on delete cascade,
  role text not null check (role in ('owner', 'admin', 'manager')),
  created_at timestamptz not null default now(),
  primary key (store_id, profile_id)
);

alter table public.products add column if not exists store_id uuid;
alter table public.delivery_areas add column if not exists store_id uuid;
alter table public.store_settings add column if not exists store_id uuid;
alter table public.orders add column if not exists store_id uuid;

update public.products
set store_id = (select id from public.stores where slug = 'sertao')
where store_id is null;

update public.delivery_areas
set store_id = (select id from public.stores where slug = 'sertao')
where store_id is null;

update public.store_settings
set store_id = (select id from public.stores where slug = 'sertao')
where store_id is null;

update public.orders
set store_id = (select id from public.stores where slug = 'sertao')
where store_id is null;

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_store_id_fkey') then
    alter table public.products
      add constraint products_store_id_fkey foreign key (store_id)
      references public.stores(id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'delivery_areas_store_id_fkey') then
    alter table public.delivery_areas
      add constraint delivery_areas_store_id_fkey foreign key (store_id)
      references public.stores(id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'store_settings_store_id_fkey') then
    alter table public.store_settings
      add constraint store_settings_store_id_fkey foreign key (store_id)
      references public.stores(id) not valid;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'orders_store_id_fkey') then
    alter table public.orders
      add constraint orders_store_id_fkey foreign key (store_id)
      references public.stores(id) not valid;
  end if;
end
$$;

create unique index if not exists store_settings_store_id_key
  on public.store_settings(store_id);
create index if not exists products_store_catalog_idx
  on public.products(store_id, type, is_available, sort_order);
create index if not exists delivery_areas_store_active_idx
  on public.delivery_areas(store_id, is_active, sort_order);
create index if not exists orders_store_created_at_idx
  on public.orders(store_id, created_at desc);
create index if not exists orders_store_status_created_at_idx
  on public.orders(store_id, status, created_at desc);
create index if not exists store_memberships_profile_store_idx
  on public.store_memberships(profile_id, store_id);

create or replace function public.legacy_store_id()
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.stores where slug = 'sertao' and is_active;
$$;

create or replace function public.is_global_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.profiles
    where id = (select auth.uid()) and role = 'admin'
  );
$$;

create or replace function public.is_admin_for_store(p_store_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select (select public.is_global_admin()) or exists (
    select 1
    from public.store_memberships m
    where m.store_id = p_store_id
      and m.profile_id = (select auth.uid())
      and m.role in ('owner', 'admin', 'manager')
  );
$$;

create or replace function public.store_id_for_slug(p_slug text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select id from public.stores where slug = lower(trim(p_slug)) and is_active;
$$;

create or replace function public.storage_store_id(p_name text)
returns uuid
language sql
stable
security definer
set search_path = ''
as $$
  select s.id
  from public.stores s
  where s.slug = nullif(pg_catalog.split_part(p_name, '/', 1), '')
    and s.is_active;
$$;

revoke all on function public.legacy_store_id() from public, anon, authenticated;
grant execute on function public.legacy_store_id() to anon, authenticated;
revoke all on function public.is_global_admin() from public, anon;
grant execute on function public.is_global_admin() to authenticated, service_role;
revoke all on function public.is_admin_for_store(uuid) from public, anon;
grant execute on function public.is_admin_for_store(uuid) to authenticated, service_role;
revoke all on function public.store_id_for_slug(text) from public, anon, authenticated;
revoke all on function public.storage_store_id(text) from public, anon, authenticated;

create or replace function public.get_store_catalog(p_slug text)
returns table (
  id uuid, type text, name text, category text, is_available boolean,
  image_url text, sort_order integer, price numeric, size_ml integer,
  extras_limit integer, description text
)
language sql
stable
security definer
set search_path = ''
as $$
  select p.id, p.type, p.name, p.category, p.is_available, p.image_url,
    p.sort_order, p.price, p.size_ml, p.extras_limit, p.description
  from public.products p
  join public.stores s on s.id = p.store_id
  where s.slug = lower(trim(p_slug))
    and s.is_active
    and p.is_available = true
  order by p.sort_order nulls last, p.name nulls last;
$$;

create or replace function public.get_store_delivery_areas(p_slug text)
returns table (id uuid, name text, fee numeric, is_active boolean, sort_order integer)
language sql
stable
security definer
set search_path = ''
as $$
  select a.id, a.name, a.fee, a.is_active, a.sort_order
  from public.delivery_areas a
  join public.stores s on s.id = a.store_id
  where s.slug = lower(trim(p_slug))
    and s.is_active
    and a.is_active = true
  order by a.sort_order, a.name;
$$;

create or replace function public.get_store_settings_public(p_slug text)
returns table (open_time text, close_time text, force_closed boolean, timezone text)
language sql
stable
security definer
set search_path = ''
as $$
  select ss.open_time, ss.close_time, ss.force_closed, s.timezone
  from public.store_settings ss
  join public.stores s on s.id = ss.store_id
  where s.slug = lower(trim(p_slug)) and s.is_active;
$$;

revoke all on function public.get_store_catalog(text) from public;
grant execute on function public.get_store_catalog(text) to anon, authenticated;
revoke all on function public.get_store_delivery_areas(text) from public;
grant execute on function public.get_store_delivery_areas(text) to anon, authenticated;
revoke all on function public.get_store_settings_public(text) from public;
grant execute on function public.get_store_settings_public(text) to anon, authenticated;

alter table public.stores enable row level security;
drop policy if exists stores_public_read_active on public.stores;
drop policy if exists stores_global_admin_all on public.stores;
create policy stores_public_read_active on public.stores
  for select to anon, authenticated using (is_active = true);
create policy stores_global_admin_all on public.stores
  for all to authenticated
  using ((select public.is_global_admin()))
  with check ((select public.is_global_admin()));
grant select on public.stores to anon, authenticated;
grant insert, update, delete on public.stores to authenticated;

alter table public.store_memberships enable row level security;
drop policy if exists memberships_read_own_or_global on public.store_memberships;
drop policy if exists memberships_global_admin_write on public.store_memberships;
create policy memberships_read_own_or_global on public.store_memberships
  for select to authenticated
  using (profile_id = (select auth.uid()) or (select public.is_global_admin()));
create policy memberships_global_admin_write on public.store_memberships
  for all to authenticated
  using ((select public.is_global_admin()))
  with check ((select public.is_global_admin()));
grant select, insert, update, delete on public.store_memberships to authenticated;

alter table public.products enable row level security;
drop policy if exists products_public_read_available on public.products;
drop policy if exists products_admin_all on public.products;
drop policy if exists products_public_read_legacy_sertao on public.products;
drop policy if exists products_admin_store on public.products;
create policy products_public_read_legacy_sertao on public.products
  for select to anon, authenticated
  using (store_id = (select public.legacy_store_id()) and is_available = true);
create policy products_admin_store on public.products
  for all to authenticated
  using (
    (store_id is null and (select public.is_global_admin()))
    or (store_id is not null and (select public.is_admin_for_store(store_id)))
  )
  with check (
    (store_id is null and (select public.is_global_admin()))
    or (store_id is not null and (select public.is_admin_for_store(store_id)))
  );
grant select on public.products to anon, authenticated;
grant insert, update, delete on public.products to authenticated;

alter table public.delivery_areas enable row level security;
drop policy if exists delivery_areas_public_read_active on public.delivery_areas;
drop policy if exists delivery_areas_admin_all on public.delivery_areas;
drop policy if exists delivery_areas_public_read_legacy_sertao on public.delivery_areas;
drop policy if exists delivery_areas_admin_store on public.delivery_areas;
create policy delivery_areas_public_read_legacy_sertao on public.delivery_areas
  for select to anon, authenticated
  using (store_id = (select public.legacy_store_id()) and is_active = true);
create policy delivery_areas_admin_store on public.delivery_areas
  for all to authenticated
  using (
    (store_id is null and (select public.is_global_admin()))
    or (store_id is not null and (select public.is_admin_for_store(store_id)))
  )
  with check (
    (store_id is null and (select public.is_global_admin()))
    or (store_id is not null and (select public.is_admin_for_store(store_id)))
  );
grant select on public.delivery_areas to anon, authenticated;
grant insert, update, delete on public.delivery_areas to authenticated;

alter table public.store_settings enable row level security;
drop policy if exists store_settings_public_read on public.store_settings;
drop policy if exists store_settings_admin_all on public.store_settings;
drop policy if exists store_settings_public_read_legacy_sertao on public.store_settings;
drop policy if exists store_settings_admin_store on public.store_settings;
create policy store_settings_public_read_legacy_sertao on public.store_settings
  for select to anon, authenticated
  using (store_id = (select public.legacy_store_id()));
create policy store_settings_admin_store on public.store_settings
  for all to authenticated
  using (
    (store_id is null and (select public.is_global_admin()))
    or (store_id is not null and (select public.is_admin_for_store(store_id)))
  )
  with check (
    (store_id is null and (select public.is_global_admin()))
    or (store_id is not null and (select public.is_admin_for_store(store_id)))
  );
grant select on public.store_settings to anon, authenticated;
grant insert, update, delete on public.store_settings to authenticated;

alter table public.orders enable row level security;
drop policy if exists orders_select_own on public.orders;
drop policy if exists orders_select_admin on public.orders;
drop policy if exists orders_update_admin on public.orders;
drop policy if exists orders_select_own_store on public.orders;
drop policy if exists orders_select_admin_store on public.orders;
drop policy if exists orders_update_admin_store on public.orders;
create policy orders_select_own_store on public.orders
  for select to authenticated using (user_id = (select auth.uid()));
create policy orders_select_admin_store on public.orders
  for select to authenticated using (
    store_id is not null and (select public.is_admin_for_store(store_id))
  );
create policy orders_update_admin_store on public.orders
  for update to authenticated
  using (store_id is not null and (select public.is_admin_for_store(store_id)))
  with check (store_id is not null and (select public.is_admin_for_store(store_id)));
grant select on public.orders to authenticated;
grant update (status) on public.orders to authenticated;

drop policy if exists product_images_admin_insert on storage.objects;
drop policy if exists product_images_admin_update on storage.objects;
drop policy if exists product_images_admin_delete on storage.objects;
drop policy if exists product_images_store_insert on storage.objects;
drop policy if exists product_images_store_update on storage.objects;
drop policy if exists product_images_store_delete on storage.objects;
create policy product_images_store_insert on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'product-images' and (
      ((position('/' in name) > 0) and
       (select public.is_admin_for_store(public.storage_store_id(name))))
      or (position('/' in name) = 0 and (select public.is_global_admin()))
    )
  );
create policy product_images_store_update on storage.objects
  for update to authenticated
  using (
    bucket_id = 'product-images' and (
      ((position('/' in name) > 0) and
       (select public.is_admin_for_store(public.storage_store_id(name))))
      or (position('/' in name) = 0 and (select public.is_global_admin()))
    )
  )
  with check (
    bucket_id = 'product-images' and (
      ((position('/' in name) > 0) and
       (select public.is_admin_for_store(public.storage_store_id(name))))
      or (position('/' in name) = 0 and (select public.is_global_admin()))
    )
  );
create policy product_images_store_delete on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'product-images' and (
      ((position('/' in name) > 0) and
       (select public.is_admin_for_store(public.storage_store_id(name))))
      or (position('/' in name) = 0 and (select public.is_global_admin()))
    )
  );

commit;
