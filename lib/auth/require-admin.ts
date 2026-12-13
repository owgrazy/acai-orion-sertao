import "server-only";

import { redirect } from "next/navigation";
import { checkAdminAccess } from "./admin-access";
import { createClient } from "@/lib/supabase/server";
import { normalizeStoreSlug } from "@/lib/store-context";

export async function requireAdmin() {
  const supabase = await createClient();

  const access = await checkAdminAccess({
    async getUser() {
      const {
        data: { user },
        error,
      } = await supabase.auth.getUser();

      return { userId: user?.id ?? null, error };
    },
    async getRole(userId) {
      const { data, error } = await supabase
        .from("profiles")
        .select("role")
        .eq("id", userId)
        .maybeSingle();

      return { role: data?.role ?? null, error };
    },
  });

  if (access.status === "unauthenticated") {
    redirect("/login");
  }

  if (access.status === "forbidden") {
    redirect("/menu");
  }

  return { ...access, supabase };
}

export async function requireStoreAdmin(storeSlug: string) {
  const supabase = await createClient();
  const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) redirect("/login");
  const slug = normalizeStoreSlug(storeSlug);
  if (!slug) redirect("/");
  const { data: store } = await supabase.from("stores").select("id").eq("slug", slug).eq("is_active", true).maybeSingle();
  if (!store) redirect("/");
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", auth.user.id).maybeSingle();
  if (profile?.role === "admin") return { supabase, userId: auth.user.id, global: true as const, storeId: store.id };
  const { data: membership } = await supabase
    .from("store_memberships")
    .select("store_id, profile_id, role")
    .eq("store_id", store.id)
    .eq("profile_id", auth.user.id)
    .in("role", ["owner", "admin", "manager"])
    .maybeSingle();
  if (!membership) redirect("/");
  return { supabase, userId: auth.user.id, global: false as const, storeId: store.id };
}
