export class OrderValidationError extends Error {}

export const ORDER_STATUSES = [
  "novo", "confirmado", "preparando", "pronto",
  "saiu_para_entrega", "entregue", "cancelado",
] as const;

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;
const IDEMPOTENCY_KEY = /^[A-Za-z0-9._:-]{16,128}$/;
const MODES = new Set(["acai", "sorvete", "mix", "milkshake", "custom"]);
const PAYMENTS = new Set(["Pix", "Cartão", "Dinheiro"]);

function text(value: unknown, label: string, max: number, required = true) {
  if (value == null && !required) return null;
  if (typeof value !== "string") throw new OrderValidationError(`${label} inválido.`);
  const clean = value.trim();
  if ((required && !clean) || clean.length > max) throw new OrderValidationError(`${label} inválido.`);
  return clean || null;
}

function uuid(value: unknown, label: string, required = false) {
  if ((value == null || value === "") && !required) return null;
  if (typeof value !== "string" || !UUID.test(value)) throw new OrderValidationError(`${label} inválido.`);
  return value;
}

function uuidList(value: unknown, label: string, max: number) {
  if (value == null) return [];
  if (!Array.isArray(value) || value.length > max) throw new OrderValidationError(`${label} inválido.`);
  return value.map((entry) => uuid(entry, label, true) as string);
}

export type SafeOrderInput = ReturnType<typeof parseSafeOrderInput>;

export function parseSafeOrderInput(value: unknown) {
  if (!value || typeof value !== "object" || Array.isArray(value)) throw new OrderValidationError("Pedido inválido.");
  const input = value as Record<string, unknown>;
  const allowed = new Set(["customerName", "customerPhone", "fulfillment", "deliveryAreaId", "address", "payment", "changeFor", "items", "idempotencyKey"]);
  if (Object.keys(input).some((key) => !allowed.has(key))) throw new OrderValidationError("O pedido contém campos não permitidos.");

  const fulfillment = input.fulfillment;
  if (fulfillment !== "delivery" && fulfillment !== "pickup") throw new OrderValidationError("Forma de recebimento inválida.");
  if (!PAYMENTS.has(String(input.payment))) throw new OrderValidationError("Forma de pagamento inválida.");
  if (!Array.isArray(input.items) || input.items.length < 1 || input.items.length > 100) throw new OrderValidationError("Itens inválidos.");

  const items = input.items.map((raw) => {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) throw new OrderValidationError("Item inválido.");
    const item = raw as Record<string, unknown>;
    const itemAllowed = new Set(["mode", "sizeId", "acaiTypeId", "sorveteIds", "extrasIds", "readyProductId", "customValueCents", "customKind", "commercialConfigId"]);
    if (Object.keys(item).some((key) => !itemAllowed.has(key))) throw new OrderValidationError("Item contém campos não permitidos.");
    if (!MODES.has(String(item.mode))) throw new OrderValidationError("Tipo de item inválido.");
    const customValueCents = item.mode === "custom" ? Number(item.customValueCents) : null;
    if (item.mode === "custom" && (customValueCents === null || !Number.isInteger(customValueCents) || customValueCents <= 0 || customValueCents > 1000000)) {
      throw new OrderValidationError("Valor personalizado inválido.");
    }
    const customKind = item.mode === "custom" && item.customKind != null ? String(item.customKind) : null;
    if (item.mode === "custom" && customKind !== null && !/^[a-z0-9_-]{1,40}$/i.test(customKind)) {
      throw new OrderValidationError("Modalidade personalizada inválida.");
    }
    const hasSize = item.sizeId !== undefined && item.sizeId !== null && item.sizeId !== "";
    const hasCustomValue = item.customValueCents !== undefined && item.customValueCents !== null && item.customValueCents !== "";
    const hasCustomKind = item.customKind !== undefined && item.customKind !== null && item.customKind !== "";
    const hasCommercialConfig = item.commercialConfigId !== undefined && item.commercialConfigId !== null && item.commercialConfigId !== "";
    if (item.mode === "custom" && hasSize) {
      throw new OrderValidationError("Uma montagem personalizada não pode incluir um tamanho convencional.");
    }
    if (item.mode !== "custom" && (hasCustomValue || hasCustomKind || hasCommercialConfig)) {
      throw new OrderValidationError("Uma montagem convencional não pode incluir regras de valor personalizado.");
    }
    const commercialConfigId = uuid(item.commercialConfigId, "Configuração comercial");
    return {
      mode: String(item.mode),
      size_id: uuid(item.sizeId, "Tamanho"),
      acai_type_id: uuid(item.acaiTypeId, "Tipo de açaí"),
      sorvete_ids: uuidList(item.sorveteIds, "Sabor", 3),
      extras_ids: uuidList(item.extrasIds, "Adicional", 30),
      ready_product_id: uuid(item.readyProductId, "Produto"),
      custom_value_cents: customValueCents,
      custom_kind: customKind,
      commercial_config_id: commercialConfigId,
    };
  });

  const idempotencyKey = input.idempotencyKey == null
    ? null
    : text(input.idempotencyKey, "Chave de idempotência", 128);
  if (idempotencyKey !== null && !IDEMPOTENCY_KEY.test(idempotencyKey)) {
    throw new OrderValidationError("Chave de idempotência inválida.");
  }

  return {
    customer_name: text(input.customerName, "Nome", 120) as string,
    customer_phone: text(input.customerPhone, "Telefone", 20) as string,
    fulfillment,
    delivery_area_id: fulfillment === "delivery" ? uuid(input.deliveryAreaId, "Área de entrega", true) : null,
    address: fulfillment === "delivery" ? text(input.address, "Endereço", 500) : null,
    payment: String(input.payment),
    change_for: input.payment === "Dinheiro" ? text(input.changeFor, "Troco", 40, false) : null,
    idempotency_key: idempotencyKey,
    items,
  };
}

