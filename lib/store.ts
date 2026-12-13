import { supabase } from "./supabaseClient"
import { DEFAULT_STORE_SLUG } from "./store-client"

export async function isStoreOpen(storeSlug = DEFAULT_STORE_SLUG){
  const { data, error } = await supabase.rpc("get_store_profile_public", { p_slug: storeSlug });
  if (error || !data) return false;
  const profile = Array.isArray(data) ? data[0] : data;
  return Boolean(profile?.is_open);

}
