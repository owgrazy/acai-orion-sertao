-- Local homologation data only. Do not apply to production.
-- This is intentionally outside supabase/migrations so it cannot change
-- production prices or commercial rules during a migration deploy.
begin;

do $standardize$
declare
  v_config record;
  v_store_slug text;
  v_second_threshold integer;
  v_second_price numeric;
  v_high_threshold integer;
  v_high_price numeric;
begin
  for v_config in
    select c.id, c.store_id, c.updated_at, c.created_at
    from public.commercial_configurations c
    where c.slug in ('acai', 'sorvete', 'mix')
      and c.updated_at = c.created_at
      and exists (select 1 from public.commercial_configuration_tiers t where t.configuration_id = c.id and t.threshold_cents = 500 and t.included_extras = 4)
      and not exists (select 1 from public.commercial_configuration_tiers t where t.configuration_id = c.id and t.threshold_cents in (1000, 1500) and t.included_extras in (2, 3))
  loop
    select s.slug into v_store_slug from public.stores s where s.id = v_config.store_id;
    if v_store_slug = 'sertao' then
      v_second_threshold := 2499; v_second_price := 24.99; v_high_threshold := 4299; v_high_price := 42.99;
    elsif v_store_slug = 'taiba' then
      v_second_threshold := 2699; v_second_price := 26.99; v_high_threshold := 4799; v_high_price := 47.99;
    else
      continue;
    end if;
    delete from public.commercial_configuration_tiers where configuration_id = v_config.id;
    insert into public.commercial_configuration_tiers(configuration_id, threshold_cents, included_extras, linked_product_id)
    values (v_config.id, 500, 2, null), (v_config.id, 1000, 3, null), (v_config.id, 1500, 4, null);
    insert into public.commercial_configuration_tiers(configuration_id, threshold_cents, included_extras, linked_product_id)
    values
      (v_config.id, v_second_threshold, 6, (select p.id from public.products p where p.store_id = v_config.store_id and p.type = 'size' and p.price = v_second_price order by p.id limit 1)),
      (v_config.id, v_high_threshold, 7, (select p.id from public.products p where p.store_id = v_config.store_id and p.type = 'size' and p.price = v_high_price order by p.id limit 1));
  end loop;
end;
$standardize$;

commit;
