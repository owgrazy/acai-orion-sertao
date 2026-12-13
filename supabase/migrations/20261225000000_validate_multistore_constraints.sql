begin;

-- Production preflight: validation only. This does not change rows. PostgreSQL
-- aborts the transaction if any legacy row violates a relationship or status.
alter table public.delivery_areas validate constraint delivery_areas_store_id_fkey;
alter table public.orders validate constraint orders_status_valid;
alter table public.orders validate constraint orders_store_id_fkey;
alter table public.products validate constraint products_category_id_fkey;
alter table public.products validate constraint products_commercial_config_id_fkey;
alter table public.products validate constraint products_store_id_fkey;
alter table public.store_settings validate constraint store_settings_store_id_fkey;

commit;
