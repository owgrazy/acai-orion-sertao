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
  sorveteLabels?: string[];

  extrasIds?: string[];
  extrasLabels?: string[];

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
const keyForStore = (storeSlug = "sertao") => `orion_cart_${storeSlug}_v1`;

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
  if (storeSlug === "sertao" && current.length === 0) {
    const legacy = readKey(LEGACY_KEY);
    if (legacy.length) {
      localStorage.setItem(key, JSON.stringify(legacy));
      localStorage.removeItem(LEGACY_KEY);
      return legacy;
    }
  }
  return current;
}

export function setCart(items: CartItem[], storeSlug = "sertao") {
  if (typeof window === "undefined") return;
  localStorage.setItem(keyForStore(storeSlug), JSON.stringify(items));
}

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
  const qty = it.paidExtrasCount ?? 0;
  const unit = it.paidExtrasUnitPrice ?? 0;
  return qty * unit;
}

export function itemBaseValue(it: CartItem) {
  return typeof it.price === "number" ? it.price : 0;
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

function labelMode(item: CartItem) {
  if (item.mode === "custom") return "Açaí personalizado";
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
  } = args;

  const itemsTotal = cartTotalValue(items);
  const grandTotal = itemsTotal + (deliveryFee || 0);

  const lines: string[] = [];

  lines.push("*Açaí Órion*");
  lines.push("");

  if (orderCode) {
    lines.push(`*Pedido:* ${orderCode}`);
  }

  lines.push(`*Nome:* ${customerName.trim()}`);
  lines.push(`*Telefone:* ${customerPhone.trim()}`);
  lines.push(`*Recebimento:* ${fulfillment === "delivery" ? "Entrega" : "Retirada"}`);

  if (fulfillment === "delivery") {
    lines.push(`*Bairro:* ${bairro || "-"}`);
    lines.push(`*Endereço:* ${address?.trim() || "-"}`);
  }

  lines.push("");

  items.forEach((it, idx) => {
    lines.push(`*${idx + 1}) ${labelMode(it)}*`);

    if (it.mode === "custom") {
      lines.push(`Valor escolhido: ${money((it.customValueCents ?? 0) / 100)}`);
      lines.push(`Adicionais: ${it.extrasLabels?.length ? it.extrasLabels.join(", ") : "-"}`);
      if (it.estimatedWeightGrams) lines.push(`Peso aproximado: ${it.estimatedWeightGrams} g`);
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
      lines.push(`Sorvetes: ${it.sorveteLabels?.length ? it.sorveteLabels.join(", ") : "-"}`);
    }

    lines.push(`Adicionais: ${it.extrasLabels?.length ? it.extrasLabels.join(", ") : "-"}`);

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
