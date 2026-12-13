-- Local-only bootstrap schema.
-- The production project already has these legacy tables, but the repository
-- does not contain their original baseline migration. This file supplies the
-- minimum schema required by the versioned security and multistore migrations
-- when running the complete Supabase stack locally. It contains no data.

create extension if not exists pgcrypto;

create table if not exists public.delivery_areas (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  fee numeric not null default 0,
  is_active boolean not null default true,
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create table if not exists public.products (
  id uuid primary key default gen_random_uuid(),
  type text not null,
  name text,
  category text,
  is_available boolean default true,
  image_url text,
  sort_order integer,
  price numeric,
  size_ml integer,
  extras_limit integer,
  description text
);

create table if not exists public.profiles (
  id uuid primary key default gen_random_uuid(),
  name text,
  role text default 'client',
  full_name text,
  phone text,
  constraint profiles_id_unique unique (id)
);

create table if not exists public.store_settings (
  id integer primary key default 1,
  open_time text default '18:00',
  close_time text default '23:30',
  force_closed boolean not null default false
);

create sequence if not exists public.orders_code_seq
  start with 1001 increment by 1 no minvalue no maxvalue cache 1;

create table if not exists public.orders (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  customer_name text not null,
  customer_phone text not null,
  fulfillment text not null check (fulfillment in ('delivery', 'pickup')),
  bairro_name text,
  delivery_fee numeric not null default 0,
  address text,
  payment text not null check (payment in ('Pix', 'Cartão', 'Dinheiro')),
  change_for text,
  items_total numeric not null default 0,
  total_final numeric not null default 0,
  items jsonb not null,
  status text not null default 'novo' check (status in ('novo', 'confirmado', 'preparando', 'pronto', 'saiu_para_entrega', 'entregue', 'cancelado')),
  status_updated_at timestamptz not null default now(),
  tracking_code text not null default substr(md5(gen_random_uuid()::text), 1, 6),
  order_code text,
  user_id uuid
);

do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'orders_user_id_fkey') then
    alter table public.orders
      add constraint orders_user_id_fkey foreign key (user_id)
      references auth.users(id) not valid;
  end if;
end
$$;

create index if not exists orders_created_at_idx on public.orders (created_at desc);
create index if not exists orders_tracking_code_idx on public.orders (tracking_code);

-- Keep the local Auth flow equivalent to production. The later security
-- migration replaces this body with the final fixed-role implementation.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.profiles (id, name, full_name, phone, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', pg_catalog.split_part(new.email, '@', 1)),
    coalesce(new.raw_user_meta_data->>'full_name', pg_catalog.split_part(new.email, '@', 1)),
    new.raw_user_meta_data->>'phone',
    'customer'
  )
  on conflict (id) do nothing;
  return new;
end;
$function$;

revoke all on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to postgres, service_role;

do $$
begin
  if not exists (
    select 1 from pg_trigger
    where tgrelid = 'auth.users'::regclass and tgname = 'on_auth_user_created'
  ) then
    create trigger on_auth_user_created
      after insert on auth.users
      for each row execute function public.handle_new_user();
  end if;
end
$$;
