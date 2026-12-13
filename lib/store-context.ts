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
  short_description?: string | null;
  cover_image_url?: string | null;
  address_street?: string | null;
  address_number?: string | null;
  address_neighborhood?: string | null;
  address_city?: string | null;
  address_complement?: string | null;
  address_reference?: string | null;
  maps_url?: string | null;
};

export function normalizeStoreSlug(value: unknown) {
  const slug = String(value ?? "").trim().toLowerCase();
  return /^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) ? slug : null;
}

export async function getStoreBySlug(slug: string): Promise<StoreContext | null> {
  const normalized = normalizeStoreSlug(slug);
  if (!normalized) return null;
  if (!process.env.NEXT_PUBLIC_SUPABASE_URL || !process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY) return null;
  const supabase = await createClient();
  const { data, error } = await supabase
    .from("stores")
    .select("id,slug,name,timezone,is_active,public_ordering_enabled,logo_url,primary_color,secondary_color,address,whatsapp,open_time,close_time,force_closed,short_description,cover_image_url,address_street,address_number,address_neighborhood,address_city,address_complement,address_reference,maps_url")
    .eq("slug", normalized)
    .maybeSingle();
  return error || !data ? null : (data as StoreContext);
}

export async function requireStoreBySlug(slug: string) {
  const store = await getStoreBySlug(slug);
  if (!store) return null;
  return store;
}
