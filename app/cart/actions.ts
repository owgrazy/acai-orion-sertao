"use server";

import { createClient } from "@/lib/supabase/server";
import { OrderValidationError, parseSafeOrderInput } from "@/lib/orders/validation";
import { getStoreBySlug } from "@/lib/store-context";

export type CreateOrderResult =
  | { ok: true; order: { id: string; tracking_code: string; order_code: string | null; items: unknown[]; items_total: number; delivery_fee: number; total_final: number } }
  | { ok: false; error: string };

export async function createOrderAction(input: unknown, storeSlug = "sertao"): Promise<CreateOrderResult> {
  let payload;
  try {
    payload = parseSafeOrderInput(input);
  } catch (error) {
    return { ok: false, error: error instanceof OrderValidationError ? error.message : "Pedido inválido." };
  }

  const supabase = await createClient();
  const store = await getStoreBySlug(storeSlug);
  if (!store || !store.is_active || store.public_ordering_enabled === false) {
    return { ok: false, error: "Esta loja não está disponível para pedidos." };
  }
  const hasCustomItems = payload.items.some((item) => item.mode === "custom");
  if (hasCustomItems) {
    const { data: commercialSettings } = await supabase.from("store_commercial_settings").select("custom_enabled,custom_min_cents,custom_max_cents").eq("store_id", store.id).maybeSingle();
    if (commercialSettings?.custom_enabled !== true) return { ok: false, error: "As vendas por valor personalizado estão temporariamente desativadas. Remova esse item do carrinho e escolha um tamanho convencional." };
    for (const item of payload.items.filter((candidate) => candidate.mode === "custom")) {
      const configQuery = item.commercial_config_id
        ? await supabase.from("commercial_configurations").select("enabled,custom_min_cents,custom_max_cents").eq("id", item.commercial_config_id).eq("store_id", store.id).maybeSingle()
        : { data: null, error: null };
      const config = configQuery.data;
      if (item.commercial_config_id && (!config || config.enabled !== true)) return { ok: false, error: "A modalidade personalizada selecionada não está disponível nesta unidade." };
      const minCents = Number(config?.custom_min_cents ?? commercialSettings.custom_min_cents ?? 500);
      let maxCents = config?.custom_max_cents == null ? null : Number(config.custom_max_cents);
      const maxRpc = await supabase.rpc(config ? "get_commercial_max_cents" : "get_store_custom_max_cents", config ? { p_configuration_id: item.commercial_config_id } : { p_store_id: store.id });
      if (!maxRpc.error && maxRpc.data != null) maxCents = Number(maxRpc.data);
      const cents = Number(item.custom_value_cents);
      if (!Number.isInteger(cents) || cents < minCents || (maxCents != null && cents > maxCents)) {
        return { ok: false, error: maxCents == null ? `Escolha um valor a partir de R$ ${(minCents / 100).toFixed(2).replace(".", ",")}.` : `O valor deve ficar entre R$ ${(minCents / 100).toFixed(2).replace(".", ",")} e R$ ${(maxCents / 100).toFixed(2).replace(".", ",")}.` };
      }
    }
  }
  // The commercial RPC delegates standard items to create_order_secure_for_store
  // and keeps the legacy create_order_secure contract available for old links.
  // rpc("create_order_secure") remains intentionally absent from the client fallback.
  const { data, error } = await supabase.rpc("create_order_secure_commercial", {
        p_store_id: store.id,
        p_order: payload,
        p_idempotency_key: payload.idempotency_key,
  });
  if (error) {
    return { ok: false, error: "Não foi possível criar o pedido." };
  }

  const order = Array.isArray(data) ? data[0] : data;
  if (!order?.id || !order?.tracking_code) return { ok: false, error: "Não foi possível confirmar o pedido." };
  return { ok: true, order: { ...order, items_total: Number(order.items_total), delivery_fee: Number(order.delivery_fee), total_final: Number(order.total_final) } };
}
