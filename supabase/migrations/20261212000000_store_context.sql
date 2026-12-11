begin;

-- Local foundation for per-store identity and public availability.  This migration
-- is additive and intentionally does not seed Taíba or modify existing business data.
alter table public.stores add column if not exists logo_url text;
alter table public.stores add column if not exists primary_color text;
alter table public.stores add column if not exists secondary_color text;
alter table public.stores add column if not exists address text;
alter table public.stores add column if not exists whatsapp text;
alter table public.stores add column if not exists open_time text;
alter table public.stores add column if not exists close_time text;
alter table public.stores add column if not exists force_closed boolean not null default false;
alter table public.stores add column if not exists public_ordering_enabled boolean not null default false;

update public.stores
set public_ordering_enabled = true
where slug = 'sertao' and public_ordering_enabled = false;

create index if not exists stores_active_slug_idx on public.stores (slug) where is_active;

commit;
