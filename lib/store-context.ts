import { createClient } from "@/lib/supabase/server";

export type StoreContext = {
  id: string;
  slug: string;
  name: string;
  timezone: string;
  is_active: boolean;
  public_ordering_enabled?: boolean;
  logo_url?: string | null;
  primary_color?: string | null;
  secondary_color?: string | null;
  address?: string | null;
  whatsapp?: string | null;
  open_time?: string | null;
  close_time?: string | null;
  force_closed?: boolean | null;
};

export function normalizeStoreSlug(value: unknown) {
  const slug = String(value ?? "").trim().toLowerCase();
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
}

export async function getStoreBySlug(slug: string): Promise<StoreContext | null> {
  const normalized = normalizeStoreSlug(slug);
  if (!normalized) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stores")
    .select("id,slug,name,timezone,is_active,public_ordering_enabled,logo_url,primary_color,secondary_color,address,whatsapp,open_time,close_time,force_closed")
    .eq("slug", normalized)
    .maybeSingle();
  return error || !data ? null : (data as StoreContext);
}

export async function requireStoreBySlug(slug: string) {
  const store = await getStoreBySlug(slug);
  if (!store) return null;
  return store;
}
