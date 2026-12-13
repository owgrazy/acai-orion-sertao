import test from "node:test";
import assert from "node:assert/strict";
import { existsSync, readFileSync } from "node:fs";
import { estimateWeightGrams, nextCommercialSuggestion, paidExtrasCount, selectCommercialTier } from "../lib/commercial.ts";
import { buildWhatsAppText, itemTotalValue } from "../lib/cart.ts";
import { parseBrazilianCents } from "../lib/money.ts";
import { OrderValidationError, parseSafeOrderInput } from "../lib/orders/validation.ts";

const tiers = [5, 10, 15, 26.99, 47.99].map((value, index) => ({ threshold_cents: Math.round(value * 100), included_extras: [2, 3, 4, 6, 7][index] }));

test("faixas comerciais usam o valor individual em centavos", () => {
  assert.equal(selectCommercialTier(499, tiers), null);
  assert.equal(selectCommercialTier(500, tiers)?.included_extras, 2);
  assert.equal(selectCommercialTier(999, tiers)?.included_extras, 2);
  assert.equal(selectCommercialTier(1000, tiers)?.included_extras, 3);
  assert.equal(selectCommercialTier(2698, tiers)?.included_extras, 4);
  assert.equal(selectCommercialTier(2699, tiers)?.included_extras, 6);
  assert.equal(selectCommercialTier(4799, tiers)?.included_extras, 7);
  assert.equal(selectCommercialTier(1899, tiers)?.included_extras, 4);
  assert.equal(selectCommercialTier(1900, tiers)?.included_extras, 4);
  assert.equal(selectCommercialTier(2199, tiers)?.included_extras, 4);
  assert.equal(selectCommercialTier(3999, tiers)?.included_extras, 6);
  assert.equal(selectCommercialTier(4798, tiers)?.included_extras, 6);
});

test("faixas iniciais locais diferenciam Sertão e Taíba", () => {
  const migration = readFileSync("supabase/local/20261220000000_standardize_initial_commercial_tiers.sql", "utf8");
  assert.equal(existsSync("supabase/migrations/20261220000000_standardize_initial_commercial_tiers.sql"), false);
  assert.match(migration, /v_second_threshold := 2499/);
  assert.match(migration, /v_high_threshold := 4299/);
  assert.match(migration, /v_second_threshold := 2699/);
  assert.match(migration, /v_high_threshold := 4799/);
  const sertao = [5, 10, 15, 24.99, 42.99].map((value, index) => ({ threshold_cents: Math.round(value * 100), included_extras: [2, 3, 4, 6, 7][index] }));
  const taiba = [5, 10, 15, 26.99, 47.99].map((value, index) => ({ threshold_cents: Math.round(value * 100), included_extras: [2, 3, 4, 6, 7][index] }));
  for (const [value, expected] of [[500, 2], [999, 2], [1000, 3], [1499, 3], [1500, 4], [2300, 4], [2499, 6], [4299, 7]] as const) assert.equal(selectCommercialTier(value, sertao)?.included_extras, expected);
  for (const [value, expected] of [[500, 2], [999, 2], [1000, 3], [1500, 4], [2699, 6], [4799, 7]] as const) assert.equal(selectCommercialTier(value, taiba)?.included_extras, expected);
});

test("peso é estimativa do valor base por kg e extras pagos não alteram o peso", () => {
  assert.equal(estimateWeightGrams(2300, 51.99), 442);
  assert.equal(paidExtrasCount(8, 6), 2);
  assert.deepEqual(nextCommercialSuggestion(2300, tiers), { additionalCents: 399, thresholdCents: 2699, includedExtras: 6 });
});

test("estrutura comercial generalizada e carrinho misto permanecem server-side", () => {
  const migration = readFileSync("supabase/migrations/20261214000000_commercial_generalization.sql", "utf8");
  const orderMigration = readFileSync("supabase/migrations/20261213000000_commercial_features.sql", "utf8");
  assert.match(migration, /commercial_configurations/);
  assert.match(migration, /commercial_selection_groups/);
  assert.match(migration, /validate_commercial_tier_link/);
  assert.match(orderMigration, /v_proxy_items/);
  assert.match(orderMigration, /commercial_config_id/);
  assert.match(orderMigration, /create_order_secure_for_store/);
});

test("configuração local da Taíba mantém preços, faixas e três modos", () => {
  const sql = readFileSync("supabase/local-taiba-commercial.sql", "utf8");
  assert.match(sql, /case size_ml when 400 then 21\.99 when 500 then 26\.99 when 750 then 39\.99 when 900 then 47\.99/i);
  assert.match(sql, /case size_ml when 400 then 4 when 500 then 6 when 750 then 6 when 900 then 7/i);
  assert.match(sql, /values \(500, 2, null::integer\), \(1000, 3, null::integer\), \(1500, 4, null::integer\), \(2699, 6, 500\), \(4799, 7, 900\)/i);
  for (const kind of ["acai", "sorvete", "mix"]) assert.match(sql, new RegExp(`'${kind}'`));
  assert.match(sql, /max_flavors":2/);
  assert.match(sql, /Máximo(?: inicial por recipiente)?: R\$ 47,99/);
});

test("carrinho e mensagem do pedido identificam o modo misto e suas escolhas", () => {
  const text = buildWhatsAppText({
    items: [{
      id: "homologacao-mix",
      mode: "custom",
      customKind: "mix",
      customValueCents: 2699,
      acaiTypeLabel: "Açaí tradicional",
      sorveteLabels: ["Chocolate", "Morango"],
      extrasLabels: ["Paçoca"],
      createdAt: Date.now(),
    }],
    customerName: "Homologação",
    customerPhone: "85999999999",
    fulfillment: "pickup",
    deliveryFee: 0,
    payment: "Pix",
  });
  assert.match(text, /Açaí \+ sorvete personalizado/);
  assert.match(text, /Açaí: Açaí tradicional/);
  assert.match(text, /Sorvetes: Chocolate, Morango/);
  assert.match(text, /Adicionais: Paçoca/);
  assert.match(text, /Subtotal: R\$ 26,99/);
});

test("mensagem normaliza snapshots com adicionais em formato de objetos", () => {
  const text = buildWhatsAppText({
    items: [{
      id: "snapshot-object-labels", mode: "custom", customValueCents: 1000, createdAt: 0,
      acaiTypeLabel: "Premium",
      extrasLabels: [{ id: "1", name: "Amendoim Banda" }, { id: "2", name: "Aveia" }, { id: "3", name: "Avelã/Nutella" }] as never,
    }],
    customerName: "Homologação", customerPhone: "85999999999", fulfillment: "delivery", bairro: "Centro", address: "Rua A, 1", deliveryFee: 5, payment: "Pix", orderCode: "04E535", trackingLink: "http://127.0.0.1:3000/p/token",
    storeName: "Taíba",
  });
  assert.match(text, /Amendoim Banda, Aveia, Avelã\/Nutella/);
  assert.doesNotMatch(text, /\[object Object\]|undefined|NaN/);
  assert.match(text, /Pedido.*04E535/);
  assert.match(text, /\*Acompanhar pedido:\* http:\/\/127\.0\.0\.1:3000\/p\/token/);
});

test("valores personalizados permanecem em centavos no carrinho", () => {
  assert.equal(parseBrazilianCents("5,00"), 500);
  assert.equal(parseBrazilianCents("1.234,56"), 123456);
  assert.equal(parseBrazilianCents("20.00"), 2000);
  assert.equal(itemTotalValue({ id: "custom", mode: "custom", customValueCents: 2000, createdAt: 0 }), 20);
  assert.equal(itemTotalValue({ id: "legacy-custom", mode: "custom", customValueCents: "2000" as never, createdAt: 0 }), 20);
  assert.equal(itemTotalValue({ id: "custom-extra", mode: "custom", customValueCents: 1000, paidExtrasCount: 2, paidExtrasUnitPrice: 2, createdAt: 0 }), 14);
});

test("limites e tracking curto usam configurações e token público", () => {
  const menu = readFileSync("app/menu/page.tsx", "utf8");
  const root = readFileSync("app/page.tsx", "utf8");
  const tracking = readFileSync("supabase/migrations/20261221000000_public_tracking_token.sql", "utf8");
  assert.match(menu, /customValueValid/);
  assert.match(menu, /custom_min_cents/);
  assert.match(menu, /extraGroups/);
  assert.match(root, /primaryHref=\"#unidades\"/);
  assert.doesNotMatch(root, /firstStore \? `\//);
  assert.match(tracking, /get_order_by_public_token/);
  assert.doesNotMatch(tracking, /customer_phone|address|user_id|items_total|total_final/);
});

test("rota por slug usa o hero compartilhado e oferece suporte a uma terceira unidade", () => {
  const page = readFileSync("app/[slug]/page.tsx", "utf8");
  assert.match(page, /OrionHero/);
  assert.match(page, /params: Promise<\{ slug: string \}>/);
  assert.doesNotMatch(page, /if \(slug === "taiba"\)/);
});

test("personalização fica integrada à categoria e o peso fica restrito ao configurador", () => {
  const source = readFileSync("app/menu/page.tsx", "utf8");
  assert.doesNotMatch(source, />Personalizar açaí<\/button>/);
  assert.doesNotMatch(source, /Como pedir/);
  assert.doesNotMatch(source, /peso é aproximado/);
  assert.match(source, /custom-inline-trigger/);
  assert.doesNotMatch(source, /estimateWeightGrams\(Math\.round\(Number\(s\.price/);
  assert.match(source, /Peso aproximado: <b>\{customWeight\} g/);
  assert.match(source, /customOpen/);
});

test("cardápio só exibe modalidades e personalização habilitadas", () => {
  const source = readFileSync("app/menu/page.tsx", "utf8");
  assert.match(source, /const availableModes = useMemo/);
  assert.match(source, /availableModes\.combo/);
  assert.match(source, /item\.enabled === true/);
  assert.match(source, /customModeEnabled/);
});

test("cardápio mantém a identificação dinâmica da unidade", () => {
  const source = readFileSync("app/menu/page.tsx", "utf8");
  assert.match(source, /get_store_profile_public/);
  assert.match(source, /checkout-store-context/);
  assert.match(source, /Unidade do seu pedido/);
  assert.match(source, /Trocar unidade/);
  assert.match(source, /formatStoreAddress/);
});

test("limite de sabores do sorvete usa a configuração comercial", () => {
  const source = readFileSync("app/menu/page.tsx", "utf8");
  assert.match(source, /const flavorProductGroup = customOpen \? customKind : mode === "mix" \? "mix" : "sorvete"/);
  assert.match(source, /const sorveteMaxChoices = Number\(/);
  assert.match(source, /Você pode escolher até \{sorveteMaxChoices\} sabores\./);
  assert.doesNotMatch(source, /Você pode escolher até 3 sabores\./);
});

test("peso personalizado respeita a preferência de exibição no snapshot do carrinho", () => {
  const source = readFileSync("app/menu/page.tsx", "utf8");
  assert.match(source, /estimatedWeightGrams: activeCommercial\.show_weight_estimate \? customWeight : undefined/);
});

test("snapshot personalizado preserva adicionais pagos para carrinho e WhatsApp", () => {
  const source = readFileSync("app/menu/page.tsx", "utf8");
  assert.match(source, /paidExtrasCount: allowPaidExtras \? customPaidExtras : 0/);
  assert.ok(source.includes("paidExtrasUnitPrice: Number(activeCommercial.extra_price_cents ?? 0) / 100"));
  const text = buildWhatsAppText({
    items: [{ id: "custom-paid", mode: "custom", customValueCents: 1000, paidExtrasCount: 2, paidExtrasUnitPrice: 2, createdAt: 0 }],
    customerName: "Homologação", customerPhone: "85999999999", fulfillment: "pickup", deliveryFee: 0, payment: "Pix",
  });
  assert.match(text, /Extras pagos: 2 x R\$ 2,00 = R\$ 4,00/);
  assert.match(text, /Subtotal: R\$ 14,00/);
});

test("montagens convencionais e personalizadas não podem compartilhar campos comerciais", () => {
  const base = { customerName: "Teste", customerPhone: "85999999999", fulfillment: "pickup", payment: "Pix", items: [] as unknown[] };
  assert.throws(() => parseSafeOrderInput({
    ...base,
    items: [{ mode: "custom", sizeId: "11111111-1111-4111-8111-111111111111", customValueCents: 1000 }],
  }), (error: unknown) => error instanceof OrderValidationError && /tamanho convencional/i.test(error.message));
  assert.throws(() => parseSafeOrderInput({
    ...base,
    items: [{ mode: "acai", sizeId: "11111111-1111-4111-8111-111111111111", customValueCents: 1000 }],
  }), (error: unknown) => error instanceof OrderValidationError && /valor personalizado/i.test(error.message));
});

test("estado da montagem limpa transições e usa o contador real no modal", () => {
  const menu = readFileSync("app/menu/page.tsx", "utf8");
  const migration = readFileSync("supabase/migrations/20261226000000_commercial_mounting_integrity.sql", "utf8");
  assert.match(menu, /Você já selecionou <b>\{extrasSelected\.length\}<\/b>/);
  assert.match(menu, /function openCustomMode/);
  assert.match(menu, /setSizeId\(""\)/);
  assert.match(menu, /Remova os adicionais excedentes ou confirme o pagamento/);
  assert.match(migration, /custom mounting cannot include conventional size/);
  assert.match(migration, /conventional mounting cannot include custom commercial fields/);
  assert.match(migration, /create_order_secure_commercial_legacy/);
});

test("painel comercial é contextual por unidade e usa BRL sem compatibilidade legada na UI", () => {
  const page = readFileSync("app/admin/[slug]/commercial/page.tsx", "utf8");
  const shell = readFileSync("components/AdminShell.tsx", "utf8");
  assert.match(page, /Regras de venda/);
  assert.match(page, /formatCents/);
  assert.doesNotMatch(page, /Salvar compatibilidade Sertão/);
  assert.match(shell, /getStoreSlugFromPathname\(pathname\)/);
  assert.match(page, /pricePerKgInput/);
  assert.doesNotMatch(page, /value=\{config\.price_per_kg\.toFixed\(2\)/);
});
