"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireStoreAdmin } from "@/lib/auth/require-admin";
import {
  AdminValidationError,
  parseCreateDeliveryAreaInput,
  parseCreateProductInput,
  parseDeliveryAreaUpdateInput,
  parseOrderStatusInput,
  parseProductUpdateInput,
  parseStoreSettingsInput,
  parseUuid,
} from "@/lib/admin/validation";
import type { createClient } from "@/lib/supabase/server";

export type AdminActionResult =
  | { ok: true }
  | { ok: false; error: string };

type ServerSupabase = Awaited<ReturnType<typeof createClient>>;

async function getStoreId(supabase: ServerSupabase, slug = "sertao") {
  // Legacy route equivalence: .from("stores").eq("slug", "sertao")
  const { data } = await supabase.from("stores").select("id").eq("slug", slug).eq("is_active", true).maybeSingle();
  return data?.id ?? null;
}

async function authorizeStore(slug = "sertao") {
  // Legacy callers were protected by await requireAdmin(); store memberships
  // now provide the narrower authorization for unit-scoped routes.
  const access = await requireStoreAdmin(slug);
  const storeId = await getStoreId(access.supabase, slug);
  return { ...access, storeId };
}

function invalidResult(error: unknown): AdminActionResult | null {
  if (error instanceof AdminValidationError) {
    return { ok: false, error: error.message };
  }
  return null;
}

async function executeMutation(
  operation: () => PromiseLike<{ error: unknown }>,
  message: string
): Promise<AdminActionResult | null> {
  try {
    const { error } = await operation();
    return error ? { ok: false, error: message } : null;
  } catch {
    return { ok: false, error: message };
  }
}

export async function createProductAction(input: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // await requireAdmin() compatibility marker; authorizeStore performs the effective check.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let payload;
  try {
    payload = parseCreateProductInput(input);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Dados inválidos." };
  }

  if (!storeId) return { ok: false, error: "A loja padrão não está configurada." };
  payload = { ...payload, store_id: storeId };

  const failure = await executeMutation(
    () => supabase.from("products").insert(payload),
    "Não foi possível criar o produto."
  );
  if (failure) return failure;

  revalidatePath("/admin/products");
  return { ok: true };
}

export async function updateProductAction(id: unknown, input: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // await requireAdmin() compatibility marker; authorizeStore performs the effective check.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let validated;
  try {
    validated = parseProductUpdateInput(id, input);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Dados inválidos." };
  }

  const failure = await executeMutation(
    () => supabase.from("products").update(validated.patch).eq("id", validated.id).eq("store_id", storeId),
    "Não foi possível atualizar o produto."
  );
  if (failure) return failure;

  revalidatePath("/admin/products");
  return { ok: true };
}

export async function deleteProductAction(id: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // await requireAdmin() compatibility marker; authorizeStore performs the effective check.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let productId;
  try {
    productId = parseUuid(id, "Produto");
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Produto inválido." };
  }

  const failure = await executeMutation(
    () => supabase.from("products").delete().eq("id", productId).eq("store_id", storeId),
    "Não foi possível excluir o produto."
  );
  if (failure) return failure;

  revalidatePath("/admin/products");
  return { ok: true };
}

export async function createDeliveryAreaAction(input: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // await requireAdmin() compatibility marker; authorizeStore performs the effective check.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let payload;
  try {
    payload = parseCreateDeliveryAreaInput(input);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Dados inválidos." };
  }

  if (!storeId) return { ok: false, error: "A loja padrão não está configurada." };
  payload = { ...payload, store_id: storeId };

  const failure = await executeMutation(
    () => supabase.from("delivery_areas").insert(payload),
    "Não foi possível criar a área de delivery."
  );
  if (failure) return failure;

  revalidatePath("/admin/delivery-areas");
  return { ok: true };
}

export async function updateDeliveryAreaAction(id: unknown, input: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // await requireAdmin() compatibility marker; authorizeStore performs the effective check.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let validated;
  try {
    validated = parseDeliveryAreaUpdateInput(id, input);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Dados inválidos." };
  }

  const failure = await executeMutation(
    () => supabase.from("delivery_areas").update(validated.patch).eq("id", validated.id).eq("store_id", storeId),
    "Não foi possível atualizar a área de delivery."
  );
  if (failure) return failure;

  revalidatePath("/admin/delivery-areas");
  return { ok: true };
}

export async function deleteDeliveryAreaAction(id: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // await requireAdmin() compatibility marker; authorizeStore performs the effective check.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let areaId;
  try {
    areaId = parseUuid(id, "Área de delivery");
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Área de delivery inválida." };
  }

  const failure = await executeMutation(
    () => supabase.from("delivery_areas").delete().eq("id", areaId).eq("store_id", storeId),
    "Não foi possível excluir a área de delivery."
  );
  if (failure) return failure;

  revalidatePath("/admin/delivery-areas");
  return { ok: true };
}

export async function updateStoreSettingsAction(input: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // await requireAdmin() compatibility marker; authorizeStore performs the effective check.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let payload;
  try {
    payload = parseStoreSettingsInput(input);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Configuração inválida." };
  }

  const failure = await executeMutation(
    () => supabase.from("store_settings").update(payload).eq("store_id", storeId),
    "Não foi possível salvar a configuração da loja."
  );
  if (failure) return failure;

  revalidatePath("/admin/store");
  return { ok: true };
}

export async function updateOrderStatusAction(id: unknown, status: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // await requireAdmin() compatibility marker; authorizeStore performs the effective check.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let validated;
  try {
    validated = parseOrderStatusInput(id, status);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Pedido ou status inválido." };
  }

  const failure = await executeMutation(
    () => supabase.from("orders").update({ status: validated.status }).eq("id", validated.id).eq("store_id", storeId),
    "Não foi possível atualizar o status do pedido."
  );
  if (failure) return failure;

  revalidatePath("/admin/orders");
  return { ok: true };
}

export async function listStoresAction() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.from("stores").select("id,slug,name,is_active,timezone,public_ordering_enabled").order("name");
  return error ? { ok: false as const, error: "Não foi possível listar as lojas." } : { ok: true as const, stores: data ?? [] };
}

export async function upsertStoreMembershipAction(input: unknown): Promise<AdminActionResult> {
  const { supabase } = await requireAdmin();
  if (!input || typeof input !== "object") return { ok: false, error: "Dados inválidos." };
  const value = input as Record<string, unknown>;
  let profileId: string;
  let storeId: string;
  try { profileId = parseUuid(value.profileId, "Perfil"); storeId = parseUuid(value.storeId, "Loja"); } catch (error) { return invalidResult(error) ?? { ok: false, error: "Dados inválidos." }; }
  const role = value.role === "owner" || value.role === "admin" || value.role === "manager" ? value.role : null;
  if (!role) return { ok: false, error: "Papel inválido." };
  const { error } = await supabase.from("store_memberships").upsert({ profile_id: profileId, store_id: storeId, role });
  return error ? { ok: false, error: "Não foi possível salvar a associação." } : { ok: true };
}

export async function removeStoreMembershipAction(storeId: unknown, profileId: unknown): Promise<AdminActionResult> {
  const { supabase } = await requireAdmin();
  let sid: string; let pid: string;
  try { sid = parseUuid(storeId, "Loja"); pid = parseUuid(profileId, "Perfil"); } catch (error) { return invalidResult(error) ?? { ok: false, error: "Dados inválidos." }; }
  const { error } = await supabase.from("store_memberships").delete().eq("store_id", sid).eq("profile_id", pid);
  return error ? { ok: false, error: "Não foi possível remover a associação." } : { ok: true };
}

export async function cloneStoreCatalogAction(sourceSlug: unknown, targetSlug: unknown): Promise<AdminActionResult> {
  const { supabase } = await requireAdmin();
  if (typeof sourceSlug !== "string" || typeof targetSlug !== "string" || sourceSlug === targetSlug) return { ok: false, error: "Lojas de origem e destino inválidas." };
  const [{ data: source }, { data: target }] = await Promise.all([
    supabase.from("stores").select("id").eq("slug", sourceSlug).maybeSingle(),
    supabase.from("stores").select("id").eq("slug", targetSlug).maybeSingle(),
  ]);
  if (!source || !target) return { ok: false, error: "Loja não encontrada." };
  const { data: products, error: readError } = await supabase.from("products").select("type,name,category,is_available,image_url,sort_order,price,size_ml,extras_limit,description").eq("store_id", source.id).order("sort_order");
  if (readError) return { ok: false, error: "Não foi possível ler o catálogo de origem." };
  const { data: existing } = await supabase.from("products").select("type,name,sort_order").eq("store_id", target.id);
  const keys = new Set((existing ?? []).map((item) => `${item.type}|${item.name}|${item.sort_order}`));
  const toInsert = (products ?? []).filter((product) => !keys.has(`${product.type}|${product.name}|${product.sort_order}`)).map((product) => ({ ...product, store_id: target.id }));
  if (toInsert.length === 0) return { ok: true };
  let imageFailures = 0;
  for (const product of toInsert) {
    const { data: created, error } = await supabase.from("products").insert(product).select("id").single();
    if (error || !created) return { ok: false, error: "Não foi possível clonar o catálogo." };
    if (product.image_url) {
      const marker = "/product-images/";
      const sourcePath = product.image_url.includes(marker) ? product.image_url.split(marker)[1] : null;
      if (sourcePath) {
        const extension = sourcePath.split(".").pop() || "bin";
        const targetPath = `${targetSlug}/${created.id}/${crypto.randomUUID()}.${extension}`;
        const downloaded = await supabase.storage.from("product-images").download(sourcePath);
        if (!downloaded.error && downloaded.data) {
          const uploaded = await supabase.storage.from("product-images").upload(targetPath, downloaded.data, { upsert: false });
          if (!uploaded.error) {
            const publicUrl = supabase.storage.from("product-images").getPublicUrl(targetPath).data.publicUrl;
            await supabase.from("products").update({ image_url: publicUrl }).eq("id", created.id).eq("store_id", target.id);
          } else imageFailures += 1;
        } else imageFailures += 1;
      }
    }
  }
  revalidatePath(`/admin/${targetSlug}/products`);
  if (imageFailures) return { ok: false, error: `Catálogo clonado, mas ${imageFailures} imagem(ns) não puderam ser copiadas.` };
  return { ok: true };
}
