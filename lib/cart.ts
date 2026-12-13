export type CartItem = {
  id: string;
  mode: "acai" | "sorvete" | "mix" | "milkshake" | "custom";
  createdAt: number;

  sizeId?: string;
  sizeLabel?: string;
  price?: number | null;

  acaiTypeId?: string;
  acaiTypeLabel?: string;

  sorveteIds?: string[];
  sorveteLabels?: unknown[];

  extrasIds?: string[];
  extrasLabels?: unknown[];

  allowPaidExtras?: boolean;
  paidExtrasCount?: number;
  paidExtrasUnitPrice?: number;

  milkshakeFlavorId?: string;
  milkshakeFlavorLabel?: string;

  readyProductType?: "milkshake" | "bebida" | "combo" | "outro";
  customValueCents?: number;
  customKind?: string;
  commercialConfigId?: string;
  includedExtrasCount?: number;
  estimatedWeightGrams?: number;
};

const LEGACY_KEY = "orion_cart_v1";
const CART_VERSION = 2;
const CART_UPDATED_EVENT = "orion-cart-updated";
let activeOwnerKey = "guest";

function ownerKey(userId: string) {
  let first = 2166136261;
  let second = 2246822519;
  for (const char of userId) {
    first ^= char.charCodeAt(0);
    first = Math.imul(first, 16777619);
    second ^= char.charCodeAt(0);
    second = Math.imul(second, 3266489917);
  }
  return `u${(first >>> 0).toString(36)}${(second >>> 0).toString(36)}`;
}

function safeStoreSlug(storeSlug: string) {
  return storeSlug.toLowerCase().replace(/[^a-z0-9_-]/g, "_");
}

const keyForStore = (storeSlug = "sertao", owner = activeOwnerKey) => `orion_cart_${safeStoreSlug(storeSlug)}_${owner}_v${CART_VERSION}`;
const legacyStoreKey = (storeSlug = "sertao") => `orion_cart_${safeStoreSlug(storeSlug)}_v1`;

function readKey(key: string): CartItem[] {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as CartItem[]) : [];
  } catch {
    return [];
  }
}

export function getCart(storeSlug = "sertao"): CartItem[] {
  if (typeof window === "undefined") return [];
  const key = keyForStore(storeSlug);
  const current = readKey(key);
  // Legacy carts have no trustworthy owner. They may only be recovered as a
  // visitor cart, never silently assigned to an authenticated account.
  if (activeOwnerKey === "guest" && current.length === 0) {
    const legacy = readKey(legacyStoreKey(storeSlug));
    const globalLegacy = storeSlug === "sertao" ? readKey(LEGACY_KEY) : [];
    const recovered = legacy.length ? legacy : globalLegacy;
    if (recovered.length) {
      localStorage.setItem(key, JSON.stringify(recovered));
      if (legacy.length) localStorage.removeItem(legacyStoreKey(storeSlug));
      if (globalLegacy.length) localStorage.removeItem(LEGACY_KEY);
      return recovered;
    }
  }
  return current;
}

export function setCart(items: CartItem[], storeSlug = "sertao") {
  if (typeof window === "undefined") return;
  localStorage.setItem(keyForStore(storeSlug), JSON.stringify(items));
  window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: { storeSlug, owner: activeOwnerKey } }));
}

export function setCartIdentity(userId: string | null | undefined) {
  activeOwnerKey = userId ? ownerKey(userId) : "guest";
}

export function mergeGuestCartIntoAccount(storeSlug: string, userId: string) {
  if (typeof window === "undefined") return [];
  const guestKey = keyForStore(storeSlug, "guest");
  const accountKey = keyForStore(storeSlug, ownerKey(userId));
  const guest = readKey(guestKey);
  const account = readKey(accountKey);
  const accountIds = new Set(account.map((item) => item.id));
  const merged = account.concat(guest.filter((item) => !accountIds.has(item.id)));
  if (guest.length) {
    localStorage.setItem(accountKey, JSON.stringify(merged));
    localStorage.removeItem(guestKey);
  }
  setCartIdentity(userId);
  window.dispatchEvent(new CustomEvent(CART_UPDATED_EVENT, { detail: { storeSlug, owner: activeOwnerKey } }));
  return merged;
}

export const CART_UPDATED_EVENT_NAME = CART_UPDATED_EVENT;

export function addToCart(item: CartItem, storeSlug = "sertao") {
  const cur = getCart(storeSlug);
  cur.push(item);
  setCart(cur, storeSlug);
}

export function removeFromCart(id: string, storeSlug = "sertao") {
  const cur = getCart(storeSlug).filter((x) => x.id !== id);
  setCart(cur, storeSlug);
}

export function clearCart(storeSlug = "sertao") {
  setCart([], storeSlug);
}

export function money(v: number) {
  return `R$ ${Number(v).toFixed(2).replace(".", ",")}`;
}

export function itemExtrasPaidValue(it: CartItem) {
  const qty = Number(it.paidExtrasCount ?? 0);
  const unit = Number(it.paidExtrasUnitPrice ?? 0);
  return qty * unit;
}

export function itemBaseValue(it: CartItem) {
  const customCents = Number(it.customValueCents);
  if (it.mode === "custom" && Number.isInteger(customCents) && customCents > 0) {
    return customCents / 100;
  }
  const price = Number(it.price);
  return Number.isFinite(price) ? price : 0;
}

export function itemTotalValue(it: CartItem) {
  return itemBaseValue(it) + itemExtrasPaidValue(it);
}

export function cartTotalValue(items: CartItem[]) {
  return items.reduce((acc, it) => acc + itemTotalValue(it), 0);
}

export function normalizePhoneBR(raw: string) {
  return (raw || "").replace(/\D/g, "");
}

export function labelName(value: unknown): string {
  if (typeof value === "string") return value.trim();
  if (typeof value === "number") return String(value);
  if (!value || typeof value !== "object") return "";
  const record = value as Record<string, unknown>;
  for (const key of ["name", "label", "title"]) {
    if (typeof record[key] === "string" && record[key].trim()) return record[key].trim();
  }
  return "";
}

export function displayLabels(values: unknown[] | null | undefined): string {
  return (values || []).map(labelName).filter(Boolean).join(", ");
}

function labelMode(item: CartItem) {
  if (item.mode === "custom") {
    if (item.customKind === "mix") return "Açaí + sorvete personalizado";
    if (item.customKind === "sorvete") return "Sorvete personalizado";
    return "Açaí personalizado";
  }
  if (item.mode === "acai") return "Açaí";
  if (item.mode === "sorvete") return "Sorvete";
  if (item.mode === "mix") return "Açaí + Sorvete";

  if (item.readyProductType === "bebida") return "Bebida";
  if (item.readyProductType === "combo") return "Combo";
  if (item.readyProductType === "outro") return "Outros produtos";

  return "Milkshake";
}

export function buildWhatsAppText(args: {
  items: CartItem[];
  customerName: string;
  customerPhone: string;
  fulfillment: "delivery" | "pickup";
  bairro?: string;
  deliveryFee: number;
  address?: string;
  payment: "Pix" | "Cartão" | "Dinheiro";
  changeFor?: string;
  orderCode?: string;
  trackingLink?: string;
  storeName?: string;
}) {
  const {
    items,
    customerName,
    customerPhone,
    fulfillment,
    bairro,
    deliveryFee,
    address,
    payment,
    changeFor,
    orderCode,
    trackingLink,
    storeName,
  } = args;

  const itemsTotal = cartTotalValue(items);
  const grandTotal = itemsTotal + (deliveryFee || 0);

  const lines: string[] = [];

  lines.push(`*Açaí Órion — ${storeName || "Unidade"}*`);
  lines.push("");

  if (orderCode) {
    lines.push(`*Pedido:* ${orderCode}`);
  }

  if (customerName.trim()) lines.push(`*Nome:* ${customerName.trim()}`);
  if (customerPhone.trim()) lines.push(`*Telefone:* ${customerPhone.trim()}`);
  lines.push(`*Recebimento:* ${fulfillment === "delivery" ? "Entrega" : "Retirada"}`);

  if (fulfillment === "delivery") {
    if (bairro?.trim()) lines.push(`*Bairro:* ${bairro.trim()}`);
    if (address?.trim()) lines.push(`*Endereço:* ${address.trim()}`);
  }

  lines.push("");

  items.forEach((it) => {
    lines.push(`*1x ${labelMode(it)}*`);

    if (it.mode === "custom") {
      const base = itemBaseValue(it);
      const extrasPaid = itemExtrasPaidValue(it);
      lines.push(`Valor escolhido: ${money(base)}`);
      if (it.acaiTypeLabel) lines.push(`Açaí: ${it.acaiTypeLabel}`);
      if (it.sorveteLabels?.length) lines.push(`Sorvetes: ${displayLabels(it.sorveteLabels) || "-"}`);
      const extras = displayLabels(it.extrasLabels);
      if (extras) lines.push(`Adicionais: ${extras}`);
      if (it.estimatedWeightGrams) lines.push(`Peso aproximado: ${it.estimatedWeightGrams} g`);
      if (extrasPaid) lines.push(`Extras pagos: ${Number(it.paidExtrasCount ?? 0)} x ${money(Number(it.paidExtrasUnitPrice ?? 0))} = ${money(extrasPaid)}`);
      lines.push(`Subtotal: ${money(base + extrasPaid)}`);
      lines.push("");
      return;
    }

    if (it.mode === "milkshake") {
      if (it.readyProductType === "milkshake") {
        lines.push(`Tamanho: ${it.sizeLabel || "-"}`);
        lines.push(`Sabor: ${it.milkshakeFlavorLabel || "-"}`);
      } else {
        lines.push(`Produto: ${it.milkshakeFlavorLabel || "-"}`);
        if (it.sizeLabel) {
          lines.push(`Tamanho: ${it.sizeLabel}`);
        }
      }

      if (typeof it.price === "number") {
        lines.push(`Valor: ${money(it.price)}`);
      }

      lines.push("");
      return;
    }

    if (it.sizeLabel) lines.push(`Tamanho: ${it.sizeLabel}`);

    if (it.mode === "acai" || it.mode === "mix") {
      lines.push(`Açaí: ${it.acaiTypeLabel || "-"}`);
    }

    if (it.mode === "sorvete" || it.mode === "mix") {
      lines.push(`Sorvetes: ${displayLabels(it.sorveteLabels) || "-"}`);
    }

    const extras = displayLabels(it.extrasLabels);
    if (extras) lines.push(`Adicionais: ${extras}`);

    const base = itemBaseValue(it);
    const extrasPaid = itemExtrasPaidValue(it);

    if (base) lines.push(`Base: ${money(base)}`);
    if (extrasPaid) lines.push(`Extras pagos: ${money(extrasPaid)}`);
    if (base || extrasPaid) lines.push(`Subtotal: ${money(base + extrasPaid)}`);

    lines.push("");
  });

  lines.push(`*Total itens:* ${money(itemsTotal)}`);
  lines.push(`*Taxa de entrega:* ${money(deliveryFee || 0)}`);
  lines.push(`*Total final:* ${money(grandTotal)}`);
  lines.push(`*Pagamento:* ${payment}`);

  if (payment === "Dinheiro" && changeFor?.trim()) {
    lines.push(`*Troco para:* ${changeFor.trim()}`);
  }

  if (trackingLink) {
    lines.push("");
    lines.push(`*Acompanhar pedido:* ${trackingLink}`);
  }

  return lines.join("\n");
}
