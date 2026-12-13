"use server";

import { createClient } from "@/lib/supabase/server";
import { getStoreBySlug } from "@/lib/store-context";

export async function saveAddressAction(storeSlug: string, input: unknown) {
  const supabase = await createClient(); const { data: auth } = await supabase.auth.getUser(); const store = await getStoreBySlug(storeSlug);
  if (!auth.user || !store || !input || typeof input !== "object") return { ok: false as const, error: "Acesso ou endereço inválido." };
  const value = input as Record<string, unknown>; const required = ["label", "street", "number", "neighborhood"];
  if (required.some((key) => typeof value[key] !== "string" || !String(value[key]).trim())) return { ok: false as const, error: "Preencha o endereço completo." };
  const { error } = await supabase.from("saved_addresses").insert({ profile_id: auth.user.id, store_id: store.id, label: String(value.label).trim().slice(0, 40), street: String(value.street).trim().slice(0, 160), number: String(value.number).trim().slice(0, 30), neighborhood: String(value.neighborhood).trim().slice(0, 120), complement: typeof value.complement === "string" ? value.complement.trim().slice(0, 160) || null : null, reference: typeof value.reference === "string" ? value.reference.trim().slice(0, 160) || null : null, is_default: value.isDefault === true });
  return error ? { ok: false as const, error: "Não foi possível salvar o endereço." } : { ok: true as const };
}

export async function updateAddressAction(storeSlug: string, id: string, input: unknown) {
  const supabase = await createClient(); const { data: auth } = await supabase.auth.getUser(); const store = await getStoreBySlug(storeSlug);
  if (!auth.user || !store || !/^[0-9a-f-]{36}$/i.test(id) || !input || typeof input !== "object") return { ok: false as const, error: "Acesso ou endereço inválido." };
  const value = input as Record<string, unknown>; const required = ["label", "street", "number", "neighborhood"];
  if (required.some((key) => typeof value[key] !== "string" || !String(value[key]).trim())) return { ok: false as const, error: "Preencha o endereço completo." };
  const { error } = await supabase.from("saved_addresses").update({ label: String(value.label).trim().slice(0, 40), street: String(value.street).trim().slice(0, 160), number: String(value.number).trim().slice(0, 30), neighborhood: String(value.neighborhood).trim().slice(0, 120), complement: typeof value.complement === "string" ? value.complement.trim().slice(0, 160) || null : null, reference: typeof value.reference === "string" ? value.reference.trim().slice(0, 160) || null : null, is_default: value.isDefault === true }).eq("id", id).eq("profile_id", auth.user.id);
  return error ? { ok: false as const, error: "Não foi possível atualizar o endereço." } : { ok: true as const };
}

export async function deleteAddressAction(id: string) {
  const supabase = await createClient(); const { data: auth } = await supabase.auth.getUser();
  if (!auth.user) return { ok: false as const, error: "Faça login para continuar." };
  const { error } = await supabase.from("saved_addresses").delete().eq("id", id).eq("profile_id", auth.user.id);
  return error ? { ok: false as const, error: "Não foi possível excluir o endereço." } : { ok: true as const };
}
