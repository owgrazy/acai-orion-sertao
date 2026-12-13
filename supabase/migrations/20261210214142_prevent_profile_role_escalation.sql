begin;

-- The auth.users trigger must never derive authorization from user-editable
-- raw_user_meta_data. Keep the existing trigger in place and replace only its
-- function body with a fixed non-admin role for every newly-created profile.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $function$
begin
  insert into public.profiles (
    id,
    name,
    full_name,
    phone,
    role
  )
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

-- This function is only a trigger implementation. It must not be callable as
-- a public RPC. Keep explicit execution for the owning/managed roles needed by
-- the existing trigger infrastructure.
revoke execute on function public.handle_new_user() from public, anon, authenticated;
grant execute on function public.handle_new_user() to postgres, service_role;

-- Defense in depth for direct Data API attempts. Existing profile INSERT/UPDATE
-- policies and the identity/role trigger remain unchanged and continue to
-- enforce ownership and the allowed profile fields.
revoke insert (role) on public.profiles from public, anon, authenticated;
revoke update (role, id) on public.profiles from public, anon, authenticated;

commit;
