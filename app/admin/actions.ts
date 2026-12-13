"use server";

import { revalidatePath } from "next/cache";
import { requireAdmin, requireStoreAdmin } from "@/lib/auth/require-admin";
import {
  AdminValidationError,
  parseCreateDeliveryAreaInput,
  parseCreateProductInput,
  parseAutoCloseSettingsInput,
  parseBulkConcludeInput,
  parseDeliveryAreaUpdateInput,
  parseOrderStatusInput,
  parseProductUpdateInput,
  parseStoreProfileInput,
  parseStoreScheduleInput,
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

type ProductCategory = { id: string; name: string; sort_order: number };

async function resolveProductCategory(
  supabase: ServerSupabase,
  storeId: string,
  payload: Record<string, unknown>,
  hasCategoryFields: boolean
) {
  if (!hasCategoryFields) return { payload };
  const categoryId = payload.category_id;
  const categoryName = payload.category;
  if (categoryId === null || categoryId === "") {
    if (categoryName === null || categoryName === undefined || categoryName === "") {
      return { payload: { ...payload, category_id: null, category: null } };
    }
  }
  let query = supabase.from("product_categories").select("id,name").eq("store_id", storeId);
  if (typeof categoryId === "string" && categoryId) query = query.eq("id", categoryId);
  else if (typeof categoryName === "string" && categoryName.trim()) query = query.ilike("name", categoryName.trim());
  else return { error: "Categoria inválida." };
  const { data, error } = await query.maybeSingle();
  if (error || !data) return { error: "Categoria não encontrada nesta unidade." };
  return { payload: { ...payload, category_id: data.id, category: data.name } };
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
  const category = await resolveProductCategory(supabase, storeId, payload as Record<string, unknown>, "category_id" in payload || "category" in payload);
  if (category.error) return { ok: false, error: category.error };
  payload = { ...category.payload, store_id: storeId };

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

  const category = await resolveProductCategory(
    supabase,
    storeId,
    validated.patch as Record<string, unknown>,
    "category_id" in validated.patch || "category" in validated.patch
  );
  if (category.error) return { ok: false, error: category.error };

  const failure = await executeMutation(
    () => supabase.from("products").update(category.payload).eq("id", validated.id).eq("store_id", storeId),
    "Não foi possível atualizar o produto."
  );
  if (failure) return failure;

  revalidatePath("/admin/products");
  return { ok: true };
}

export async function listProductCategoriesAction(storeSlug = "sertao"): Promise<
  | { ok: true; categories: Array<ProductCategory & { product_count: number }> }
  | { ok: false; error: string }
> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId) return { ok: false, error: "Unidade não encontrada." };
  const [{ data: categories, error }, { data: products, error: productsError }] = await Promise.all([
    supabase.from("product_categories").select("id,name,sort_order").eq("store_id", storeId).order("sort_order").order("name"),
    supabase.from("products").select("category_id").eq("store_id", storeId),
  ]);
  if (error || productsError) return { ok: false, error: "Não foi possível carregar as categorias." };
  const counts = new Map<string, number>();
  for (const product of products ?? []) {
    if (product.category_id) counts.set(product.category_id, (counts.get(product.category_id) ?? 0) + 1);
  }
  return {
    ok: true,
    categories: ((categories ?? []) as ProductCategory[]).map((category) => ({
      ...category,
      product_count: counts.get(category.id) ?? 0,
    })),
  };
}

export async function createProductCategoryAction(
  input: unknown,
  storeSlug = "sertao"
): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId || !input || typeof input !== "object") return { ok: false, error: "Nome de categoria inválido." };
  const value = input as Record<string, unknown>;
  const name = typeof value.name === "string" ? value.name.trim() : "";
  const sortOrder = typeof value.sort_order === "number" && Number.isInteger(value.sort_order) ? value.sort_order : 0;
  if (name.length < 1 || name.length > 80 || sortOrder < 0) return { ok: false, error: "Nome ou ordem inválidos." };
  const { error } = await supabase.from("product_categories").insert({ store_id: storeId, name, sort_order: sortOrder });
  if (error) return { ok: false, error: error.code === "23505" ? "Já existe uma categoria com esse nome." : "Não foi possível criar a categoria." };
  revalidatePath(`/admin/${storeSlug}/products`);
  return { ok: true };
}

export async function renameProductCategoryAction(
  id: unknown,
  name: unknown,
  storeSlug = "sertao"
): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let categoryId: string;
  try { categoryId = parseUuid(id, "Categoria"); } catch (error) { return invalidResult(error) ?? { ok: false, error: "Categoria inválida." }; }
  if (typeof name !== "string" || name.trim().length < 1 || name.trim().length > 80) return { ok: false, error: "Nome de categoria inválido." };
  const { error } = await supabase.rpc("rename_product_category", { p_store_id: storeId, p_category_id: categoryId, p_name: name.trim() });
  if (error) return { ok: false, error: error.message.includes("Já existe") ? "Já existe uma categoria com esse nome." : "Não foi possível renomear a categoria." };
  revalidatePath(`/admin/${storeSlug}/products`);
  revalidatePath(`/admin/${storeSlug}/menu`);
  return { ok: true };
}

export async function deleteProductCategoryAction(
  id: unknown,
  reassignTo: unknown,
  storeSlug = "sertao"
): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let categoryId: string;
  try { categoryId = parseUuid(id, "Categoria"); } catch (error) { return invalidResult(error) ?? { ok: false, error: "Categoria inválida." }; }
  let destination: string | null = null;
  if (reassignTo !== null && reassignTo !== undefined && reassignTo !== "") {
    try { destination = parseUuid(reassignTo, "Categoria de destino"); } catch (error) { return invalidResult(error) ?? { ok: false, error: "Categoria de destino inválida." }; }
  }
  const { error } = await supabase.rpc("delete_product_category", { p_store_id: storeId, p_category_id: categoryId, p_reassign_to: destination });
  if (error) return { ok: false, error: error.message.includes("possui produtos") ? "Transfira os produtos antes de excluir esta categoria." : "Não foi possível excluir a categoria." };
  revalidatePath(`/admin/${storeSlug}/products`);
  revalidatePath(`/admin/${storeSlug}/menu`);
  return { ok: true };
}

export async function reorderProductCategoriesAction(ids: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!Array.isArray(ids) || ids.some((id) => typeof id !== "string")) return { ok: false, error: "Ordem inválida." };
  try { ids.forEach((id) => parseUuid(id, "Categoria")); } catch (error) { return invalidResult(error) ?? { ok: false, error: "Categoria inválida." }; }
  const { error } = await supabase.rpc("reorder_product_categories", { p_store_id: storeId, p_category_ids: ids });
  if (error) return { ok: false, error: "Não foi possível salvar a ordem das categorias." };
  revalidatePath(`/admin/${storeSlug}/products`);
  revalidatePath(`/admin/${storeSlug}/menu`);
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

export async function updateStoreProfileAction(input: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  // Store profile and operating hours are committed together by the database RPC.
  const { supabase, storeId } = await authorizeStore(storeSlug);
  let payload;
  try {
    if (!input || typeof input !== "object") throw new AdminValidationError("Configuração inválida.");
    const value = input as Record<string, unknown>;
    // id, timezone and cover_image_url are read-only/form-state fields. The
    // photo has its own protected endpoint and timezone is managed per unit.
    payload = parseStoreProfileInput({
      name: value.name,
      short_description: value.short_description,
      address_street: value.address_street,
      address_number: value.address_number,
      address_neighborhood: value.address_neighborhood,
      address_city: value.address_city,
      address_complement: value.address_complement,
      address_reference: value.address_reference,
      maps_url: value.maps_url,
      whatsapp: value.whatsapp,
      open_time: value.open_time,
      close_time: value.close_time,
      force_closed: value.force_closed,
    });
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Configuração inválida." };
  }
  if (!storeId) return { ok: false, error: "Unidade não encontrada." };
  try {
    const { error } = await supabase.rpc("save_store_profile", { p_store_id: storeId, p_data: payload });
    if (error) return { ok: false, error: "Não foi possível salvar as configurações da unidade." };
  } catch {
    return { ok: false, error: "Não foi possível salvar as configurações da unidade." };
  }
  revalidatePath(`/admin/${storeSlug}/store`);
  revalidatePath(`/admin/${storeSlug}`);
  revalidatePath(storeSlug === "sertao" ? "/" : `/${storeSlug}`);
  return { ok: true };
}

export async function updateStoreScheduleAction(input: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId) return { ok: false, error: "Unidade não encontrada." };
  let payload;
  try {
    payload = parseStoreScheduleInput(input);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Horários inválidos." };
  }
  try {
    const { error } = await supabase.rpc("save_store_schedule", {
      p_store_id: storeId,
      p_weekly: payload.weekly,
      p_exceptions: payload.exceptions,
      p_temporary_closed_until: payload.temporary_closed_until,
      p_temporary_close_reason: payload.temporary_close_reason,
      p_force_closed: payload.force_closed,
    });
    if (error) return { ok: false, error: "Não foi possível salvar os horários desta unidade." };
  } catch {
    return { ok: false, error: "Não foi possível salvar os horários desta unidade." };
  }
  revalidatePath(`/admin/${storeSlug}/store`);
  revalidatePath(`/admin/${storeSlug}`);
  revalidatePath(`/${storeSlug}`);
  revalidatePath(`/${storeSlug}/menu`);
  revalidatePath("/");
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

export async function bulkConcludeOrdersAction(input: unknown, storeSlug = "sertao"): Promise<AdminActionResult & { updated?: number }> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId) return { ok: false, error: "Unidade não encontrada." };
  let payload;
  try {
    payload = parseBulkConcludeInput(input);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Seleção de pedidos inválida." };
  }
  try {
    const { data, error } = await supabase.rpc("bulk_conclude_orders", {
      p_store_id: storeId,
      p_order_ids: payload.order_ids,
    });
    if (error) return { ok: false, error: "Não foi possível concluir os pedidos selecionados." };
    revalidatePath(`/admin/${storeSlug}/orders`);
    revalidatePath(`/admin/${storeSlug}`);
    return { ok: true, updated: Number(data ?? 0) };
  } catch {
    return { ok: false, error: "Não foi possível concluir os pedidos selecionados." };
  }
}

export async function updateAutoCloseSettingsAction(input: unknown, storeSlug = "sertao"): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId) return { ok: false, error: "Unidade não encontrada." };
  let payload;
  try {
    payload = parseAutoCloseSettingsInput(input);
  } catch (error) {
    return invalidResult(error) ?? { ok: false, error: "Configuração de encerramento inválida." };
  }
  const failure = await executeMutation(
    () => supabase.from("store_settings").update({ auto_close_enabled: payload.enabled, auto_close_after_hours: payload.after_hours }).eq("store_id", storeId),
    "Não foi possível salvar o encerramento automático."
  );
  if (failure) return failure;
  revalidatePath(`/admin/${storeSlug}/store`);
  return { ok: true };
}

export async function listStoresAction() {
  const { supabase } = await requireAdmin();
  const { data, error } = await supabase.from("stores").select("id,slug,name,is_active,timezone,public_ordering_enabled").order("name");
  return error ? { ok: false as const, error: "Não foi possível listar as lojas." } : { ok: true as const, stores: data ?? [] };
}

export async function listAuthorizedStoresAction() {
  const { supabase, userId } = await requireAdmin();
  const { data: profile } = await supabase.from("profiles").select("role").eq("id", userId).maybeSingle();
  if (profile?.role === "admin") {
    const { data, error } = await supabase.from("stores").select("slug,name,is_active").eq("is_active", true).order("name");
    return error ? { ok: false as const, error: "Não foi possível listar as unidades." } : { ok: true as const, stores: data ?? [] };
  }
  const { data: memberships, error: membershipError } = await supabase.from("store_memberships").select("store_id,stores(slug,name,is_active)").eq("profile_id", userId).in("role", ["owner", "admin", "manager"]);
  if (membershipError) return { ok: false as const, error: "Não foi possível listar as unidades." };
  type AuthorizedStore = { slug: string; name: string; is_active: boolean };
  const stores = (memberships ?? []).flatMap((membership) => {
    const relation = membership.stores as unknown as AuthorizedStore | AuthorizedStore[] | null;
    return Array.isArray(relation) ? relation : relation ? [relation] : [];
  }).filter((store): store is AuthorizedStore => store.is_active).sort((a, b) => a.name.localeCompare(b.name));
  return { ok: true as const, stores };
}

export async function listCommercialConfigurationsAction(storeSlug: string) {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId) return { ok: false as const, error: "Loja não encontrada." };
  const { data, error } = await supabase.from("commercial_configurations").select("id,slug,name,description,product_group,enabled,price_per_kg,custom_min_cents,custom_max_cents,extra_price_cents,show_weight_estimate,tier_mode,guidance_text,sort_order,selection_rules").eq("store_id", storeId).order("sort_order").order("name");
  if (error) return { ok: false as const, error: "Não foi possível listar as configurações." };
  if ((data ?? []).length > 0) return { ok: true as const, configurations: data ?? [] };

  // Sertão ainda possui sua configuração comercial no modelo legado. Exibi-la
  // como rascunho de compatibilidade evita que a tela sugira perda de dados;
  // nada é gravado até que a administradora salve explicitamente uma regra.
  const [{ data: legacy }, { data: legacyTiers }] = await Promise.all([
    supabase.from("store_commercial_settings").select("price_per_kg,custom_enabled,custom_min_cents,custom_max_cents,extra_price_cents,show_weight_estimate,tier_mode,guidance_text").eq("store_id", storeId).maybeSingle(),
    supabase.from("store_custom_tiers").select("threshold_cents,included_extras,linked_product_id").eq("store_id", storeId).order("threshold_cents"),
  ]);
  if (!legacy) return { ok: true as const, configurations: [] };
  return {
    ok: true as const,
    configurations: [{
      id: undefined,
      slug: "legacy",
      name: "Configuração atual",
      description: "Regras comerciais existentes desta unidade.",
      product_group: "acai",
      enabled: legacy.custom_enabled === true,
      price_per_kg: Number(legacy.price_per_kg ?? 0),
      custom_min_cents: Number(legacy.custom_min_cents ?? 500),
      custom_max_cents: legacy.custom_max_cents == null ? null : Number(legacy.custom_max_cents),
      extra_price_cents: Number(legacy.extra_price_cents ?? 0),
      show_weight_estimate: legacy.show_weight_estimate === true,
      tier_mode: legacy.tier_mode === "automatic" ? "automatic" : "manual",
      guidance_text: legacy.guidance_text ?? null,
      sort_order: 0,
      selection_rules: { max_flavors: 3 },
      legacy_tiers: legacyTiers ?? [],
    }],
  };
}

export async function getCommercialSalesSettingsAction(storeSlug: string) {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId) return { ok: false as const, error: "Loja não encontrada." };
  const { data, error } = await supabase.from("store_commercial_settings").select("custom_enabled").eq("store_id", storeId).maybeSingle();
  if (error) return { ok: false as const, error: "Não foi possível carregar a disponibilidade das modalidades." };
  return { ok: true as const, enabled: data?.custom_enabled === true };
}

export async function setCommercialSalesEnabledAction(storeSlug: string, enabled: unknown): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId || typeof enabled !== "boolean") return { ok: false, error: "Disponibilidade inválida." };
  const failure = await executeMutation(
    () => supabase.from("store_commercial_settings").update({ custom_enabled: enabled }).eq("store_id", storeId),
    "Não foi possível atualizar a disponibilidade das modalidades."
  );
  if (failure) return failure;
  revalidatePath(`/admin/${storeSlug}/commercial`);
  revalidatePath(storeSlug === "sertao" ? "/" : `/${storeSlug}`);
  revalidatePath(`/${storeSlug}/menu`);
  return { ok: true };
}

export async function setCommercialConfigurationEnabledAction(storeSlug: string, configurationId: unknown, enabled: unknown): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId || typeof configurationId !== "string" || !/^[0-9a-f-]{36}$/i.test(configurationId) || typeof enabled !== "boolean") return { ok: false, error: "Modalidade inválida." };
  const failure = await executeMutation(
    () => supabase.from("commercial_configurations").update({ enabled }).eq("id", configurationId).eq("store_id", storeId),
    "Não foi possível atualizar a modalidade."
  );
  if (failure) return failure;
  revalidatePath(`/admin/${storeSlug}/commercial`);
  revalidatePath(`/${storeSlug}/menu`);
  return { ok: true };
}

export async function upsertCommercialConfigurationAction(storeSlug: string, input: unknown): Promise<AdminActionResult & { configurationId?: string }> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId || !input || typeof input !== "object") return { ok: false, error: "Configuração inválida." };
  const value = input as Record<string, unknown>; const slug = typeof value.slug === "string" ? value.slug.trim().toLowerCase() : ""; const name = typeof value.name === "string" ? value.name.trim() : "";
  const id = typeof value.id === "string" && /^[0-9a-f-]{36}$/i.test(value.id) ? value.id : null;
  const pricePerKg = Number(value.pricePerKg); const minCents = Number(value.customMinCents); const maxCents = value.customMaxCents == null || value.customMaxCents === "" ? null : Number(value.customMaxCents); const extraPriceCents = Number(value.extraPriceCents);
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || name.length < 1 || name.length > 80 || !Number.isFinite(pricePerKg) || pricePerKg <= 0 || !Number.isInteger(minCents) || minCents <= 0 || (maxCents !== null && (!Number.isInteger(maxCents) || maxCents < minCents)) || !Number.isInteger(extraPriceCents) || extraPriceCents < 0) return { ok: false, error: "Configuração inválida." };
  const rawRules = value.selectionRules && typeof value.selectionRules === "object" ? value.selectionRules as Record<string, unknown> : {};
  const maxFlavors = rawRules.max_flavors == null ? 3 : Number(rawRules.max_flavors);
  if (!Number.isInteger(maxFlavors) || maxFlavors < 1 || maxFlavors > 20) return { ok: false, error: "Regra de seleção inválida." };
  const payload = { store_id: storeId, slug, name, description: typeof value.description === "string" ? value.description.trim().slice(0, 500) || null : null, product_group: typeof value.productGroup === "string" ? value.productGroup.trim().slice(0, 80) || "catalog" : "catalog", enabled: value.enabled === true, price_per_kg: pricePerKg, custom_min_cents: minCents, custom_max_cents: maxCents, extra_price_cents: extraPriceCents, show_weight_estimate: value.showWeightEstimate === true, tier_mode: value.tierMode === "automatic" ? "automatic" : "manual", guidance_text: typeof value.guidanceText === "string" ? value.guidanceText.trim().slice(0, 1000) || null : null, sort_order: Number.isInteger(value.sortOrder) ? Number(value.sortOrder) : 0, selection_rules: { ...rawRules, max_flavors: maxFlavors } };
  const query = id ? supabase.from("commercial_configurations").update(payload).eq("id", id).eq("store_id", storeId).select("id").single() : supabase.from("commercial_configurations").insert(payload).select("id").single();
  const { data, error } = await query;
  return error || !data ? { ok: false, error: "Não foi possível salvar a configuração." } : { ok: true, configurationId: data.id };
}

export async function replaceGenericCommercialTiersAction(storeSlug: string, configurationId: string, tiers: unknown): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId || !/^[0-9a-f-]{36}$/i.test(configurationId) || !Array.isArray(tiers) || tiers.length === 0) return { ok: false, error: "Faixas inválidas." };
  const { data: configuration } = await supabase.from("commercial_configurations").select("id").eq("id", configurationId).eq("store_id", storeId).maybeSingle();
  if (!configuration) return { ok: false, error: "Configuração não encontrada." };
  const normalized = tiers.map((tier) => ({ threshold_cents: Number((tier as Record<string, unknown>).threshold_cents), included_extras: Number((tier as Record<string, unknown>).included_extras), linked_product_id: typeof (tier as Record<string, unknown>).linked_product_id === "string" ? (tier as Record<string, unknown>).linked_product_id : null }));
  if (normalized.some((tier) => !Number.isInteger(tier.threshold_cents) || tier.threshold_cents <= 0 || !Number.isInteger(tier.included_extras) || tier.included_extras < 0) || new Set(normalized.map((tier) => tier.threshold_cents)).size !== normalized.length) return { ok: false, error: "Faixas inválidas ou duplicadas." };
  const linkedIds = normalized.map((tier) => tier.linked_product_id).filter((id): id is string => Boolean(id));
  if (linkedIds.length) {
    const { data: products, error } = await supabase.from("products").select("id,type,store_id").in("id", linkedIds).eq("store_id", storeId);
    if (error || (products ?? []).length !== new Set(linkedIds).size || (products ?? []).some((product) => product.type !== "size")) return { ok: false, error: "Produto vinculado inválido para esta unidade." };
  }
  const { error: deleteError } = await supabase.from("commercial_configuration_tiers").delete().eq("configuration_id", configurationId);
  if (deleteError) return { ok: false, error: "Não foi possível atualizar as faixas." };
  const { error } = await supabase.from("commercial_configuration_tiers").insert(normalized.map((tier) => ({ ...tier, configuration_id: configurationId })));
  return error ? { ok: false, error: "Não foi possível salvar as faixas." } : { ok: true };
}

export async function replaceCommercialSelectionGroupsAction(storeSlug: string, configurationId: string, groups: unknown): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId || !/^[0-9a-f-]{36}$/i.test(configurationId) || !Array.isArray(groups)) return { ok: false, error: "Grupos inválidos." };
  const { data: configuration } = await supabase.from("commercial_configurations").select("id").eq("id", configurationId).eq("store_id", storeId).maybeSingle();
  if (!configuration) return { ok: false, error: "Configuração não encontrada." };
  const normalized = groups.map((group) => {
    const value = group as Record<string, unknown>;
    return { name: typeof value.name === "string" ? value.name.trim().slice(0, 80) : "", description: typeof value.description === "string" ? value.description.trim().slice(0, 300) || null : null, required: value.required === true, min_choices: Number(value.min_choices ?? 0), max_choices: Number(value.max_choices ?? 1), allow_repeat: value.allow_repeat === true, extra_price_cents: Number(value.extra_price_cents ?? 0), enabled: value.enabled !== false, sort_order: Number(value.sort_order ?? 0), option_ids: Array.isArray(value.option_ids) ? value.option_ids.filter((id): id is string => typeof id === "string" && /^[0-9a-f-]{36}$/i.test(id)) : [] };
  });
  if (normalized.some((group) => !group.name || !Number.isInteger(group.min_choices) || !Number.isInteger(group.max_choices) || group.min_choices < 0 || group.max_choices < group.min_choices || !Number.isInteger(group.extra_price_cents) || group.extra_price_cents < 0 || group.option_ids.length > 100)) return { ok: false, error: "Grupo ou opções inválidos." };
  const optionIds = [...new Set(normalized.flatMap((group) => group.option_ids))];
  if (optionIds.length) {
    const { data: options, error } = await supabase.from("products").select("id").eq("store_id", storeId).in("id", optionIds);
    if (error || (options ?? []).length !== optionIds.length) return { ok: false, error: "Há opções de outra unidade ou inexistentes." };
  }
  const { error: clearError } = await supabase.from("commercial_selection_groups").delete().eq("configuration_id", configurationId);
  if (clearError) return { ok: false, error: "Não foi possível atualizar os grupos." };
  for (const group of normalized) {
    const { data: created, error } = await supabase.from("commercial_selection_groups").insert({ configuration_id: configurationId, name: group.name, description: group.description, required: group.required, min_choices: group.min_choices, max_choices: group.max_choices, allow_repeat: group.allow_repeat, extra_price_cents: group.extra_price_cents, enabled: group.enabled, sort_order: group.sort_order }).select("id").single();
    if (error || !created) return { ok: false, error: "Não foi possível salvar os grupos." };
    if (group.option_ids.length) {
      const { error: optionError } = await supabase.from("commercial_selection_options").insert(group.option_ids.map((product_id, index) => ({ group_id: created.id, product_id, sort_order: index })));
      if (optionError) return { ok: false, error: "Não foi possível salvar as opções." };
    }
  }
  return { ok: true };
}

export async function saveCommercialConfigurationAction(storeSlug: string, input: unknown): Promise<AdminActionResult & { configurationId?: string }> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId || !input || typeof input !== "object") return { ok: false, error: "Configuração inválida." };
  const value = input as Record<string, unknown>;
  const configuration = value.configuration;
  const tiers = value.tiers;
  const groups = value.groups;
  if (!configuration || typeof configuration !== "object" || !Array.isArray(tiers) || !Array.isArray(groups)) return { ok: false, error: "Configuração inválida." };
  const raw = configuration as Record<string, unknown>;
  const id = raw.id == null || raw.id === "" ? null : raw.id;
  if (id !== null && (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id))) return { ok: false, error: "Configuração inválida." };
  try {
    const { data, error } = await supabase.rpc("save_commercial_configuration_atomic", {
      p_store_id: storeId,
      p_configuration: {
        id,
        slug: raw.slug,
        name: raw.name,
        description: raw.description ?? null,
        product_group: raw.product_group,
        enabled: raw.enabled === true,
        price_per_kg: raw.price_per_kg,
        custom_min_cents: raw.custom_min_cents,
        custom_max_cents: raw.custom_max_cents ?? null,
        extra_price_cents: raw.extra_price_cents,
        show_weight_estimate: raw.show_weight_estimate === true,
        tier_mode: raw.tier_mode,
        guidance_text: raw.guidance_text ?? null,
        sort_order: raw.sort_order ?? 0,
        selection_rules: raw.selection_rules ?? {},
      },
      p_tiers: tiers,
      p_groups: groups,
    });
    if (error || !data) return { ok: false, error: "Não foi possível salvar as regras de forma atômica." };
    revalidatePath(`/admin/${storeSlug}/commercial`);
    return { ok: true, configurationId: data as string };
  } catch {
    return { ok: false, error: "Não foi possível salvar as regras de forma atômica." };
  }
}

export async function createStoreAction(input: unknown): Promise<AdminActionResult> {
  const { supabase } = await requireAdmin();
  if (!input || typeof input !== "object") return { ok: false, error: "Dados inválidos." };
  const value = input as Record<string, unknown>; const slug = typeof value.slug === "string" ? value.slug.trim().toLowerCase() : ""; const name = typeof value.name === "string" ? value.name.trim() : "";
  if (!/^[a-z0-9]+(?:-[a-z0-9]+)*$/.test(slug) || name.length < 2 || name.length > 120) return { ok: false, error: "Nome ou slug inválido." };
  const { data: created, error } = await supabase.from("stores").insert({ slug, name, timezone: "America/Fortaleza", is_active: true, public_ordering_enabled: false }).select("id").single();
  if (error || !created) return { ok: false, error: "Não foi possível criar a unidade." };
  const { data: lastSetting } = await supabase.from("store_settings").select("id").order("id", { ascending: false }).limit(1).maybeSingle();
  const nextId = Number(lastSetting?.id ?? 0) + 1;
  const { error: settingsError } = await supabase.from("store_settings").insert({ id: nextId, store_id: created.id, open_time: "00:00", close_time: "00:00", force_closed: false });
  if (settingsError) return { ok: false, error: "A unidade foi criada, mas não foi possível preparar os horários." };
  return { ok: true };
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
  const { data: products, error: readError } = await supabase.from("products").select("id,type,name,category,is_available,image_url,sort_order,price,size_ml,extras_limit,description").eq("store_id", source.id).order("sort_order");
  if (readError) return { ok: false, error: "Não foi possível ler o catálogo de origem." };
  const { data: existing } = await supabase.from("products").select("id,type,name,sort_order").eq("store_id", target.id);
  const existingByKey = new Map((existing ?? []).map((item) => [`${item.type}|${item.name}|${item.sort_order}`, item.id]));
  const keys = new Set(existingByKey.keys());
  const toInsert = (products ?? []).filter((product) => !keys.has(`${product.type}|${product.name}|${product.sort_order}`)).map((product) => { const { id, ...rest } = product; void id; return { ...rest, store_id: target.id }; });
  let imageFailures = 0;
  const productMap = new Map<string, string>();
  for (const product of products ?? []) {
    const targetId = existingByKey.get(`${product.type}|${product.name}|${product.sort_order}`);
    if (targetId) productMap.set(product.id, targetId);
  }
  for (const product of toInsert) {
    const { data: created, error } = await supabase.from("products").insert(product).select("id").single();
    if (error || !created) return { ok: false, error: "Não foi possível clonar o catálogo." };
    const sourceProduct = (products ?? []).find((candidate) => candidate.type === product.type && candidate.name === product.name && candidate.sort_order === product.sort_order);
    if (sourceProduct) productMap.set(sourceProduct.id, created.id);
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
  const { data: sourceConfigs } = await supabase.from("commercial_configurations").select("slug,name,description,product_group,enabled,price_per_kg,custom_min_cents,custom_max_cents,extra_price_cents,show_weight_estimate,tier_mode,guidance_text,sort_order,selection_rules,id").eq("store_id", source.id);
  for (const sourceConfig of sourceConfigs ?? []) {
    const { data: targetConfig, error: targetConfigError } = await supabase.from("commercial_configurations").upsert({ store_id: target.id, slug: sourceConfig.slug, name: sourceConfig.name, description: sourceConfig.description, product_group: sourceConfig.product_group, enabled: false, price_per_kg: sourceConfig.price_per_kg, custom_min_cents: sourceConfig.custom_min_cents, custom_max_cents: sourceConfig.custom_max_cents, extra_price_cents: sourceConfig.extra_price_cents, show_weight_estimate: sourceConfig.show_weight_estimate, tier_mode: sourceConfig.tier_mode, guidance_text: sourceConfig.guidance_text, sort_order: sourceConfig.sort_order, selection_rules: sourceConfig.selection_rules }, { onConflict: "store_id,slug" }).select("id").single();
    if (targetConfigError || !targetConfig) return { ok: false, error: "Não foi possível clonar as configurações comerciais." };
    const { data: sourceTiers } = await supabase.from("commercial_configuration_tiers").select("threshold_cents,included_extras,linked_product_id").eq("configuration_id", sourceConfig.id);
    if (sourceTiers?.length) {
      const { error: tierError } = await supabase.from("commercial_configuration_tiers").upsert(sourceTiers.map((tier) => ({ configuration_id: targetConfig.id, threshold_cents: tier.threshold_cents, included_extras: tier.included_extras, linked_product_id: tier.linked_product_id ? productMap.get(tier.linked_product_id) ?? null : null })), { onConflict: "configuration_id,threshold_cents" });
      if (tierError) return { ok: false, error: "Não foi possível clonar as faixas comerciais." };
    }
    const { data: sourceGroups } = await supabase.from("commercial_selection_groups").select("id,name,description,required,min_choices,max_choices,allow_repeat,extra_price_cents,enabled,sort_order").eq("configuration_id", sourceConfig.id);
    for (const sourceGroup of sourceGroups ?? []) {
      const { data: targetGroup } = await supabase.from("commercial_selection_groups").upsert({ configuration_id: targetConfig.id, name: sourceGroup.name, description: sourceGroup.description, required: sourceGroup.required, min_choices: sourceGroup.min_choices, max_choices: sourceGroup.max_choices, allow_repeat: sourceGroup.allow_repeat, extra_price_cents: sourceGroup.extra_price_cents, enabled: sourceGroup.enabled, sort_order: sourceGroup.sort_order }, { onConflict: "configuration_id,name" }).select("id").single();
      if (!targetGroup) return { ok: false, error: "Não foi possível clonar os grupos comerciais." };
      const { data: sourceOptions } = await supabase.from("commercial_selection_options").select("product_id,sort_order").eq("group_id", sourceGroup.id);
      const clonedOptions = (sourceOptions ?? []).filter((option) => productMap.has(option.product_id)).map((option) => ({ group_id: targetGroup.id, product_id: productMap.get(option.product_id) as string, sort_order: option.sort_order }));
      if (clonedOptions.length) {
        const { error: optionError } = await supabase.from("commercial_selection_options").upsert(clonedOptions, { onConflict: "group_id,product_id" });
        if (optionError) return { ok: false, error: "Não foi possível clonar as opções comerciais." };
      }
    }
  }
  revalidatePath(`/admin/${targetSlug}/products`);
  if (imageFailures) return { ok: false, error: `Catálogo clonado, mas ${imageFailures} imagem(ns) não puderam ser copiadas.` };
  return { ok: true };
}

export async function updateCommercialSettingsAction(storeSlug: string, input: unknown): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!input || typeof input !== "object" || !storeId) return { ok: false, error: "Configuração inválida." };
  const value = input as Record<string, unknown>;
  const pricePerKg = Number(value.pricePerKg);
  const minCents = Number(value.customMinCents);
  const maxCents = value.customMaxCents == null || value.customMaxCents === "" ? null : Number(value.customMaxCents);
  const extraPriceCents = Number(value.extraPriceCents);
  if (!Number.isFinite(pricePerKg) || pricePerKg <= 0 || !Number.isInteger(minCents) || minCents <= 0 || (maxCents !== null && (!Number.isInteger(maxCents) || maxCents < minCents)) || !Number.isInteger(extraPriceCents) || extraPriceCents < 0) return { ok: false, error: "Valores comerciais inválidos." };
  const { error } = await supabase.from("store_commercial_settings").upsert({ store_id: storeId, price_per_kg: pricePerKg, custom_enabled: value.customEnabled === true, custom_min_cents: minCents, custom_max_cents: maxCents, extra_price_cents: extraPriceCents, show_weight_estimate: value.showWeightEstimate === true, tier_mode: value.tierMode === "automatic" ? "automatic" : "manual", guidance_text: typeof value.guidanceText === "string" ? value.guidanceText.trim().slice(0, 1000) || null : null });
  if (error) return { ok: false, error: "Não foi possível salvar as configurações comerciais." };
  revalidatePath(`/admin/${storeSlug}/commercial`);
  return { ok: true };
}

export async function replaceCommercialTiersAction(storeSlug: string, tiers: unknown): Promise<AdminActionResult> {
  const { supabase, storeId } = await authorizeStore(storeSlug);
  if (!storeId || !Array.isArray(tiers) || tiers.length === 0) return { ok: false, error: "Configure ao menos uma faixa." };
  const normalized = tiers.map((tier) => ({ threshold_cents: Number((tier as Record<string, unknown>).threshold_cents), included_extras: Number((tier as Record<string, unknown>).included_extras), linked_product_id: typeof (tier as Record<string, unknown>).linked_product_id === "string" ? (tier as Record<string, unknown>).linked_product_id : null }));
  if (normalized.some((tier) => !Number.isInteger(tier.threshold_cents) || tier.threshold_cents <= 0 || !Number.isInteger(tier.included_extras) || tier.included_extras < 0) || new Set(normalized.map((tier) => tier.threshold_cents)).size !== normalized.length) return { ok: false, error: "Faixas inválidas ou duplicadas." };
  normalized.sort((a, b) => a.threshold_cents - b.threshold_cents);
  const linkedIds = normalized.map((tier) => tier.linked_product_id).filter((id): id is string => Boolean(id));
  if (linkedIds.length) {
    const { data: linkedProducts, error: linkedError } = await supabase.from("products").select("id,type,store_id,is_available").in("id", linkedIds).eq("store_id", storeId);
    if (linkedError || (linkedProducts ?? []).length !== new Set(linkedIds).size || (linkedProducts ?? []).some((product) => product.type !== "size")) return { ok: false, error: "Produto vinculado inválido para esta unidade." };
  }
  const { error: deleteError } = await supabase.from("store_custom_tiers").delete().eq("store_id", storeId);
  if (deleteError) return { ok: false, error: "Não foi possível atualizar as faixas." };
  const { error } = await supabase.from("store_custom_tiers").insert(normalized.map((tier) => ({ ...tier, store_id: storeId })));
  return error ? { ok: false, error: "Não foi possível salvar as faixas." } : { ok: true };
}
