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
