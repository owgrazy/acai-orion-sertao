-- Local/product category management.
-- Categories are unit-scoped and keep the legacy products.category text as a
-- compatibility projection while category_id becomes the stable reference.

create table if not exists public.product_categories (
  id uuid primary key default gen_random_uuid(),
  store_id uuid not null references public.stores(id) on delete cascade,
  name text not null check (char_length(btrim(name)) between 1 and 80),
  sort_order integer not null default 0,
  created_at timestamptz not null default now()
);

create unique index if not exists product_categories_store_name_key
  on public.product_categories (store_id, lower(btrim(name)));
create index if not exists product_categories_store_order_idx
  on public.product_categories (store_id, sort_order, lower(name));

alter table public.products add column if not exists category_id uuid;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_category_id_fkey') then
    alter table public.products
      add constraint products_category_id_fkey
      foreign key (category_id) references public.product_categories(id)
      on delete set null not valid;
  end if;
end
$$;

-- Preserve the existing spelling of the first row for case-insensitive
-- duplicates, then link every legacy product to that canonical category.
insert into public.product_categories (store_id, name, sort_order)
select distinct on (p.store_id, lower(btrim(p.category)))
  p.store_id,
  btrim(p.category),
  coalesce(min(p.sort_order) over (partition by p.store_id, lower(btrim(p.category))), 0)
from public.products p
where p.store_id is not null
  and p.category is not null
  and char_length(btrim(p.category)) between 1 and 80
order by p.store_id, lower(btrim(p.category)), p.sort_order nulls last, p.name nulls last
on conflict (store_id, (lower(btrim(name)))) do nothing;

update public.products p
set category_id = c.id,
    category = c.name
from public.product_categories c
where p.store_id = c.store_id
  and p.category is not null
  and lower(btrim(p.category)) = lower(btrim(c.name))
  and (p.category_id is distinct from c.id or p.category is distinct from c.name);

create or replace function public.sync_product_category_reference()
returns trigger
language plpgsql
set search_path = public, pg_temp
as $$
declare
  resolved_name text;
begin
  if new.category_id is not null then
    select c.name into resolved_name
    from public.product_categories c
    where c.id = new.category_id and c.store_id = new.store_id;
    if resolved_name is null then
      raise exception 'Categoria inválida para esta unidade';
    end if;
    new.category := resolved_name;
  elsif new.category is not null and char_length(btrim(new.category)) > 0 then
    select c.id, c.name into new.category_id, new.category
    from public.product_categories c
    where c.store_id = new.store_id
      and lower(btrim(c.name)) = lower(btrim(new.category))
    limit 1;
  end if;
  return new;
end;
$$;

drop trigger if exists products_sync_category_reference on public.products;
create trigger products_sync_category_reference
before insert or update of store_id, category, category_id on public.products
for each row execute function public.sync_product_category_reference();

alter table public.product_categories enable row level security;
drop policy if exists product_categories_public_read on public.product_categories;
drop policy if exists product_categories_admin_insert on public.product_categories;
drop policy if exists product_categories_admin_update on public.product_categories;
drop policy if exists product_categories_admin_delete on public.product_categories;
create policy product_categories_public_read on public.product_categories
  for select to anon, authenticated
  using (exists (
    select 1 from public.stores s
    where s.id = product_categories.store_id and s.is_active
  ));
create policy product_categories_admin_insert on public.product_categories
  for insert to authenticated
  with check ((select public.is_admin_for_store(store_id)));
create policy product_categories_admin_update on public.product_categories
  for update to authenticated
  using ((select public.is_admin_for_store(store_id)))
  with check ((select public.is_admin_for_store(store_id)));
create policy product_categories_admin_delete on public.product_categories
  for delete to authenticated
  using ((select public.is_admin_for_store(store_id)));
grant select on public.product_categories to anon, authenticated;
grant insert, update, delete on public.product_categories to authenticated;

create or replace function public.rename_product_category(
  p_store_id uuid,
  p_category_id uuid,
  p_name text
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  normalized text := btrim(p_name);
begin
  if not public.is_admin_for_store(p_store_id) then
    raise exception 'Não autorizado';
  end if;
  if char_length(normalized) not between 1 and 80 then
    raise exception 'Nome de categoria inválido';
  end if;
  if not exists (select 1 from public.product_categories where id = p_category_id and store_id = p_store_id) then
    raise exception 'Categoria não encontrada';
  end if;
  if exists (
    select 1 from public.product_categories
    where store_id = p_store_id and id <> p_category_id and lower(btrim(name)) = lower(normalized)
  ) then
    raise exception 'Já existe uma categoria com esse nome';
  end if;
  update public.product_categories set name = normalized where id = p_category_id;
  update public.products set category = normalized where store_id = p_store_id and category_id = p_category_id;
end;
$$;

create or replace function public.delete_product_category(
  p_store_id uuid,
  p_category_id uuid,
  p_reassign_to uuid default null
)
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
declare
  target_name text;
  linked_count integer;
begin
  if not public.is_admin_for_store(p_store_id) then
    raise exception 'Não autorizado';
  end if;
  if not exists (select 1 from public.product_categories where id = p_category_id and store_id = p_store_id) then
    raise exception 'Categoria não encontrada';
  end if;
  select count(*) into linked_count from public.products where store_id = p_store_id and category_id = p_category_id;
  if linked_count > 0 and p_reassign_to is null then
    raise exception 'Categoria possui produtos vinculados';
  end if;
  if p_reassign_to is not null then
    select name into target_name from public.product_categories
    where id = p_reassign_to and store_id = p_store_id and id <> p_category_id;
    if target_name is null then raise exception 'Categoria de destino inválida'; end if;
    update public.products
    set category_id = p_reassign_to, category = target_name
    where store_id = p_store_id and category_id = p_category_id;
  end if;
  delete from public.product_categories where id = p_category_id and store_id = p_store_id;
end;
$$;

create or replace function public.reorder_product_categories(p_store_id uuid, p_category_ids uuid[])
returns void
language plpgsql
security invoker
set search_path = public, pg_temp
as $$
begin
  if not public.is_admin_for_store(p_store_id) then raise exception 'Não autorizado'; end if;
  if exists (
    select 1 from public.product_categories c
    where c.store_id = p_store_id
      and not (c.id = any(p_category_ids))
  ) or exists (
    select 1 from unnest(p_category_ids) x(id)
    where not exists (select 1 from public.product_categories c where c.store_id = p_store_id and c.id = x.id)
  ) then
    raise exception 'A ordem de categorias não pertence a esta unidade';
  end if;
  update public.product_categories c
  set sort_order = x.position - 1
  from unnest(p_category_ids) with ordinality x(id, position)
  where c.id = x.id and c.store_id = p_store_id;
end;
$$;

revoke all on function public.rename_product_category(uuid, uuid, text) from public, anon;
revoke all on function public.delete_product_category(uuid, uuid, uuid) from public, anon;
revoke all on function public.reorder_product_categories(uuid, uuid[]) from public, anon;
grant execute on function public.rename_product_category(uuid, uuid, text) to authenticated;
grant execute on function public.delete_product_category(uuid, uuid, uuid) to authenticated;
grant execute on function public.reorder_product_categories(uuid, uuid[]) to authenticated;

-- Keep public catalog responses compatible while preferring the normalized name.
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
  select p.id, p.type, p.name, coalesce(c.name, p.category), p.is_available, p.image_url,
    p.sort_order, p.price, p.size_ml, p.extras_limit, p.description
  from public.products p
  join public.stores s on s.id = p.store_id
  left join public.product_categories c on c.id = p.category_id
  where s.slug = lower(trim(p_slug))
    and s.is_active
    and p.is_available = true
  order by
    case when p.type = 'extra' then c.sort_order else 0 end nulls last,
    p.sort_order nulls last,
    p.name nulls last;
$$;
revoke all on function public.get_store_catalog(text) from public;
grant execute on function public.get_store_catalog(text) to anon, authenticated;
