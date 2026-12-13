begin;

create index if not exists orders_tracking_code_public_idx
  on public.orders (tracking_code);

drop function if exists public.get_order_by_public_token(text);
create function public.get_order_by_public_token(p_token text)
returns table (
  id uuid, store_slug text, order_code text, created_at timestamptz,
  fulfillment text, status text, status_updated_at timestamptz
)
language sql stable security definer set search_path = ''
as $$
  select o.id, s.slug, o.order_code::text, o.created_at,
    o.fulfillment::text, o.status, o.status_updated_at
  from public.orders o
  join public.stores s on s.id = o.store_id
  where o.tracking_code = p_token
    and length(p_token) between 6 and 128
    and s.is_active
  limit 1;
$$;

revoke all on function public.get_order_by_public_token(text) from public;
grant execute on function public.get_order_by_public_token(text) to anon, authenticated;

commit;
