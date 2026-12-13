"use client";
/* eslint-disable react-hooks/set-state-in-effect */
import { makeId } from "@/lib/id";
import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import AppHeader from "@/components/AppHeader";
import RadioPill from "@/components/ui/RadioPill";
import CheckPill from "@/components/ui/CheckPill";
import { supabase } from "@/lib/supabaseClient";
import { addToCart, CART_UPDATED_EVENT_NAME, CartItem, getCart, itemTotalValue, mergeGuestCartIntoAccount, money, setCartIdentity } from "@/lib/cart";
import { ui } from "@/lib/ui";
import { getStoreSlugFromPathname, storePath } from "@/lib/store-client";
import { estimateWeightGrams, nextCommercialSuggestion, selectCommercialTier } from "@/lib/commercial";
import { parseBrazilianCents } from "@/lib/money";
import { Toast } from "@/components/ui/Toast";

type ProductType =
  | "size"
  | "acai_type"
  | "sorvete_flavor"
  | "milkshake"
  | "extra"
  | "bebida"
  | "outro"
  | "combo";

type Mode =
  | "acai"
  | "sorvete"
  | "mix"
  | "milkshake"
  | "bebida"
  | "outro"
  | "combo"
  | "custom";

type Product = {
  id: string;
  type: ProductType;
  name: string;
  description: string | null;
  category: string | null;
  price: number | null;
  size_ml: number | null;
  extras_limit: number | null;
  image_url: string | null;
  is_available: boolean;
  sort_order: number;
};

type ExtraGroup = { key: string; label: string; items: Product[] };

function extraGroupAnchor(label: string) {
  const normalized = label
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLocaleLowerCase("pt-BR")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-|-$/g, "");
  return `extras-${normalized || "outros"}`;
}

function formatExtraGroupLabel(label: string) {
  const value = label.trim();
  return value ? `${value.charAt(0).toLocaleUpperCase("pt-BR")}${value.slice(1)}` : "Outros adicionais";
}

type CommercialConfig = {
  id?: string;
  name?: string;
  product_group?: string;
  enabled?: boolean;
  price_per_kg: number;
  custom_enabled?: boolean;
  custom_min_cents: number;
  custom_max_cents: number | null;
  extra_price_cents: number;
  show_weight_estimate: boolean;
  guidance_text: string | null;
  selection_rules?: Record<string, unknown>;
  tiers: { threshold_cents: number; included_extras: number }[];
};

type StorePublic = {
  name: string;
  address: string | null;
  address_street: string | null;
  address_number: string | null;
  address_neighborhood: string | null;
  address_city: string | null;
  is_open: boolean;
  public_ordering_enabled: boolean;
  status_message?: string | null;
};

export default function MenuPage() {
  const pathname = usePathname();
  const storeSlug = getStoreSlugFromPathname(pathname);
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");

  const [mode, setMode] = useState<Mode>("acai");

  const [sizes, setSizes] = useState<Product[]>([]);
  const [acaiTypes, setAcaiTypes] = useState<Product[]>([]);
  const [sorveteFlavors, setSorveteFlavors] = useState<Product[]>([]);
  const [milkshakes, setMilkshakes] = useState<Product[]>([]);
  const [bebidas, setBebidas] = useState<Product[]>([]);
  const [outros, setOutros] = useState<Product[]>([]);
  const [combos, setCombos] = useState<Product[]>([]);
  const [extras, setExtras] = useState<Product[]>([]);
  const [storeProfile, setStoreProfile] = useState<StorePublic | null>(null);
  const [commercial, setCommercial] = useState<CommercialConfig | null>(null);
  const [commercialConfigs, setCommercialConfigs] = useState<CommercialConfig[]>([]);
  const [customKind, setCustomKind] = useState<"acai" | "sorvete" | "mix">("acai");
  const [customOpen, setCustomOpen] = useState(false);
  const [customValue, setCustomValue] = useState("");

  const [sizeId, setSizeId] = useState("");
  const [acaiTypeId, setAcaiTypeId] = useState("");
  const [sorveteSelected, setSorveteSelected] = useState<string[]>([]);
  const [extrasSelected, setExtrasSelected] = useState<string[]>([]);

  const [preview, setPreview] = useState<{ url: string; title: string } | null>(null);

  const [allowPaidExtras, setAllowPaidExtras] = useState(false);
  const [paidModalOpen, setPaidModalOpen] = useState(false);
  const [pendingExtraId, setPendingExtraId] = useState<string | null>(null);

  const [cartCount, setCartCount] = useState(0);
  const [cartTotal, setCartTotal] = useState(0);
  const [cartReady, setCartReady] = useState(false);
  const [notice, setNotice] = useState("");

  const [milkshakeQty, setMilkshakeQty] = useState<Record<string, number>>({});
  const [bebidaQty, setBebidaQty] = useState<Record<string, number>>({});
  const [outroQty, setOutroQty] = useState<Record<string, number>>({});
  const [comboQty, setComboQty] = useState<Record<string, number>>({});

  const selectedSize = useMemo(() => sizes.find((s) => s.id === sizeId), [sizes, sizeId]);
  const extrasLimit = selectedSize?.extras_limit ?? 0;
  const flavorProductGroup = customOpen ? customKind : mode === "mix" ? "mix" : "sorvete";
  const sorveteMaxChoices = Number((commercialConfigs.find((item) => item.product_group === flavorProductGroup)?.selection_rules?.max_flavors) ?? 3);

  const refreshFloatingCart = useCallback(() => {
    const items = getCart(storeSlug);
    setCartCount(items.length);
    setCartTotal(items.reduce((acc, item) => acc + itemTotalValue(item), 0));
  }, [storeSlug]);

  useEffect(() => {
    let cancelled = false;
    const syncIdentity = async (knownUserId?: string | null) => {
      const userId = knownUserId === undefined ? (await supabase.auth.getUser()).data.user?.id ?? null : knownUserId;
      if (cancelled) return;
      if (userId) mergeGuestCartIntoAccount(storeSlug, userId);
      else setCartIdentity(null);
      refreshFloatingCart();
      setCartReady(true);
    };
    const timer = window.setTimeout(() => void syncIdentity(), 0);
    const onFocus = () => refreshFloatingCart();
    const onStorage = () => refreshFloatingCart();
    const onCartUpdated = () => refreshFloatingCart();
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event: string, session: { user: { id: string } } | null) => {
      window.setTimeout(() => void syncIdentity(session?.user?.id ?? null), 0);
    });

    window.addEventListener("focus", onFocus);
    window.addEventListener("storage", onStorage);
    window.addEventListener(CART_UPDATED_EVENT_NAME, onCartUpdated);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      window.removeEventListener("focus", onFocus);
      window.removeEventListener("storage", onStorage);
      window.removeEventListener(CART_UPDATED_EVENT_NAME, onCartUpdated);
      subscription.unsubscribe();
    };
  }, [refreshFloatingCart, storeSlug]);

  useEffect(() => {
    (async () => {
      setLoading(true);
      setErr("");

      const { data, error } = await supabase.rpc("get_store_catalog", { p_slug: storeSlug });
      const { data: commercialData } = await supabase.rpc("get_store_commercial_config", { p_slug: storeSlug });
      const { data: genericCommercialData } = await supabase.rpc("get_store_commercial_configurations", { p_slug: storeSlug });
      const { data: storeProfileData } = await supabase.rpc("get_store_profile_public", { p_slug: storeSlug });

      setLoading(false);

      if (error) {
        setErr(error.message);
        return;
      }

      const all = (data || []) as Product[];
      const config = (Array.isArray(commercialData) ? commercialData[0] : commercialData) as CommercialConfig | null;
      const profile = (Array.isArray(storeProfileData) ? storeProfileData[0] : storeProfileData) as StorePublic | null;
      if (config) setCommercial(config);
      setStoreProfile(profile);
      const genericConfigs = (genericCommercialData || []) as CommercialConfig[];
      setCommercialConfigs(genericConfigs);

      setSizes(all.filter((p) => p.type === "size"));
      setAcaiTypes(all.filter((p) => p.type === "acai_type"));
      setSorveteFlavors(all.filter((p) => p.type === "sorvete_flavor"));
      setMilkshakes(all.filter((p) => p.type === "milkshake"));
      setBebidas(all.filter((p) => p.type === "bebida"));
      setOutros(all.filter((p) => p.type === "outro"));
      setCombos(all.filter((p) => p.type === "combo"));
      setExtras(all.filter((p) => p.type === "extra"));
    })();
  }, [storeSlug]);

  useEffect(() => {
    setCustomOpen(false);
    setCustomValue("");
    setCustomKind(mode === "sorvete" || mode === "mix" ? mode : "acai");
    setSizeId("");
    setAcaiTypeId("");
    setSorveteSelected([]);
    setExtrasSelected([]);

    setMilkshakeQty({});
    setBebidaQty({});
    setOutroQty({});
    setComboQty({});

    setAllowPaidExtras(false);
    setPaidModalOpen(false);
    setPendingExtraId(null);

  }, [mode]);

  useEffect(() => {
    setExtrasSelected([]);
    setAllowPaidExtras(false);
    setPaidModalOpen(false);
    setPendingExtraId(null);
  }, [sizeId]);

  function toggleSorvete(id: string) {
    setSorveteSelected((prev) => {
      if (prev.includes(id)) {
        return prev.filter((x) => x !== id);
      }

      if (prev.length >= sorveteMaxChoices) {
        setNotice(`Você pode escolher até ${sorveteMaxChoices} sabores de sorvete.`);
        return prev;
      }

      return [...prev, id];
    });
  }

  function requestPaidExtras(extraId: string) {
    setPendingExtraId(extraId);
    setPaidModalOpen(true);
  }

  function confirmPaidExtrasYes() {
    setAllowPaidExtras(true);
    setPaidModalOpen(false);

    if (pendingExtraId) {
      setExtrasSelected((prev) => (prev.includes(pendingExtraId) ? prev : [...prev, pendingExtraId]));
    }

    setPendingExtraId(null);
  }

  function confirmPaidExtrasNo() {
    setPaidModalOpen(false);
    setPendingExtraId(null);
  }

  function toggleExtra(id: string) {
    if (!sizeId && !customOpen) return;

    const has = extrasSelected.includes(id);
    if (has) {
      setExtrasSelected(extrasSelected.filter((x) => x !== id));
      return;
    }

    const includedLimit = customOpen ? customIncluded : extrasLimit;
    if (!allowPaidExtras && extrasSelected.length >= includedLimit) {
      requestPaidExtras(id);
      return;
    }

    setExtrasSelected([...extrasSelected, id]);
  }

  function changeQty(
    setter: React.Dispatch<React.SetStateAction<Record<string, number>>>,
    id: string,
    delta: number
  ) {
    setter((prev) => {
      const next = (prev[id] || 0) + delta;
      return {
        ...prev,
        [id]: Math.max(0, next),
      };
    });
  }

  const extraGroups = useMemo<ExtraGroup[]>(() => {
    const groups = new Map<string, Product[]>();
    for (const extra of extras) {
      const label = extra.category?.trim() || "Outros adicionais";
      const key = label.toLocaleLowerCase("pt-BR");
      const current = groups.get(key) || [];
      current.push(extra);
      groups.set(key, current);
    }
    return Array.from(groups, ([key, items]) => ({
      key,
      label: formatExtraGroupLabel(items[0]?.category || "Outros adicionais"),
      items,
    }));
  }, [extras]);

  const selectedGeneric = commercialConfigs.find((item) => item.product_group === customKind && item.enabled === true) ?? null;
  const activeCommercial = selectedGeneric ?? (commercial?.custom_enabled === true ? commercial : null);
  const customCents = parseBrazilianCents(customValue) ?? 0;
  const customValueValid = Boolean(activeCommercial && customCents > 0 && customCents >= activeCommercial.custom_min_cents && (activeCommercial.custom_max_cents == null || customCents <= activeCommercial.custom_max_cents));
  const customTier = customValueValid && activeCommercial ? selectCommercialTier(customCents, activeCommercial.tiers) : null;
  const customIncluded = customTier?.included_extras ?? 0;
  const customWeight = customValueValid && activeCommercial?.price_per_kg ? estimateWeightGrams(customCents, activeCommercial.price_per_kg) : 0;
  const customExtraOverflow = customValueValid ? Math.max(extrasSelected.length - customIncluded, 0) : 0;
  const customPaidExtras = allowPaidExtras ? customExtraOverflow : 0;
  const customSuggestion = customValueValid && activeCommercial ? nextCommercialSuggestion(customCents, activeCommercial.tiers) : null;
  const customValueError = customValue.trim() && activeCommercial
    ? customCents < activeCommercial.custom_min_cents
      ? `Escolha um valor a partir de ${money(activeCommercial.custom_min_cents / 100)}.`
      : activeCommercial.custom_max_cents != null && customCents > activeCommercial.custom_max_cents
        ? `O valor máximo por recipiente é ${money(activeCommercial.custom_max_cents / 100)}.`
        : null
    : null;

  const includedExtrasForMount = customOpen ? customIncluded : extrasLimit;
  const paidExtrasCount = useMemo(() => {
    if (!sizeId && !customOpen) return 0;
    const over = extrasSelected.length - includedExtrasForMount;
    return allowPaidExtras ? Math.max(0, over) : 0;
  }, [allowPaidExtras, customOpen, extrasSelected.length, includedExtrasForMount, sizeId]);
  const extraPrice = Number((customOpen ? activeCommercial?.extra_price_cents : commercial?.extra_price_cents) ?? 0) / 100;
  const paidExtrasValue = paidExtrasCount * extraPrice;

  const customModeEnabled = useCallback((group: "acai" | "sorvete" | "mix") =>
    commercialConfigs.some((item) => item.product_group === group && item.enabled === true) ||
    (group === "acai" && commercial?.custom_enabled === true), [commercial?.custom_enabled, commercialConfigs]);

  const availableModes = useMemo(() => ({
    acai: acaiTypes.length > 0 && (sizes.length > 0 || customModeEnabled("acai")),
    sorvete: sorveteFlavors.length > 0 && (sizes.length > 0 || customModeEnabled("sorvete")),
    mix: acaiTypes.length > 0 && sorveteFlavors.length > 0 && (sizes.length > 0 || customModeEnabled("mix")),
    milkshake: milkshakes.length > 0,
    bebida: bebidas.length > 0,
    outro: outros.length > 0,
    combo: combos.length > 0,
  }), [acaiTypes.length, bebidas.length, combos.length, customModeEnabled, milkshakes.length, outros.length, sizes.length, sorveteFlavors.length]);

  const firstAvailableMode = (Object.entries(availableModes).find(([, available]) => available)?.[0] ?? "acai") as Mode;

  useEffect(() => {
    if (mode !== "custom" && !availableModes[mode]) setMode(firstAvailableMode);
  }, [availableModes, firstAvailableMode, mode]);

  useEffect(() => {
    if (!customOpen) return;
    // Changing the custom value changes the commercial tier. Any previous
    // consent to paid extras must be re-confirmed for the new tier.
    setAllowPaidExtras(false);
    setPaidModalOpen(false);
    setPendingExtraId(null);
  }, [customCents, customIncluded, customOpen]);

  function openCustomMode(kind: "acai" | "sorvete" | "mix") {
    setCustomKind(kind);
    setCustomOpen(true);
    setCustomValue("");
    setSizeId("");
    setAcaiTypeId("");
    setSorveteSelected([]);
    setExtrasSelected([]);
    setAllowPaidExtras(false);
    setPaidModalOpen(false);
    setPendingExtraId(null);
  }

  function closeCustomMode() {
    setCustomOpen(false);
    setCustomValue("");
    setExtrasSelected([]);
    setAllowPaidExtras(false);
    setPaidModalOpen(false);
    setPendingExtraId(null);
  }

  function addReadyProductMultiple(
    list: Product[],
    qtyMap: Record<string, number>,
    ReadyType: "milkshake" | "bebida" | "combo" | "outro"
  ) {
    const selectedItems = list.filter((p) => (qtyMap[p.id] || 0) > 0);

    if (!selectedItems.length) {
      setNotice("Selecione pelo menos 1 item.");
      return false;
    }

    for (const product of selectedItems) {
      const qty = qtyMap[product.id] || 0;

      for (let i = 0; i < qty; i++) {
        const item: CartItem = {
          id: makeId(),
          mode: "milkshake",
          readyProductType: ReadyType,
          milkshakeFlavorId: product.id,
          milkshakeFlavorLabel: product.name || "",
          sizeLabel: product.size_ml ? `${product.size_ml}ml` : "",
          price: product.price ?? null,
          createdAt: Date.now(),
        };

        addToCart(item, storeSlug);
      }
    }

    refreshFloatingCart();
    setNotice("Adicionado ao carrinho.");
    return true;
  }

  function handleAddToCart() {
    if (!cartReady) {
      setNotice("Carregando seu carrinho. Tente novamente em instantes.");
      return;
    }
    if (customOpen) {
      if (!activeCommercial || ("custom_enabled" in activeCommercial ? !activeCommercial.custom_enabled : !activeCommercial.enabled) || !customValueValid || !customTier || ((customKind === "sorvete" || customKind === "mix") && (sorveteSelected.length < 1 || sorveteSelected.length > sorveteMaxChoices)) || ((customKind === "acai" || customKind === "mix") && !acaiTypeId)) {
        setNotice(customValueError || "Informe um valor válido dentro das faixas configuradas.");
        return;
      }
      if (extrasSelected.length > includedExtrasForMount && !allowPaidExtras) {
        setNotice("Remova os adicionais excedentes ou confirme o pagamento dos extras.");
        return;
      }
      addToCart({ id: makeId(), mode: "custom", customKind, commercialConfigId: activeCommercial.id, customValueCents: customCents, acaiTypeId: (customKind === "acai" || customKind === "mix") ? acaiTypeId : undefined, acaiTypeLabel: (customKind === "acai" || customKind === "mix") ? acaiTypes.find((item) => item.id === acaiTypeId)?.name : undefined, sorveteIds: (customKind === "sorvete" || customKind === "mix") ? sorveteSelected : [], sorveteLabels: (customKind === "sorvete" || customKind === "mix") ? sorveteSelected.map((id) => sorveteFlavors.find((item) => item.id === id)?.name).filter(Boolean) as string[] : [], extrasIds: extrasSelected, extrasLabels: extrasSelected.map((id) => extras.find((item) => item.id === id)?.name).filter(Boolean) as string[], includedExtrasCount: customIncluded, paidExtrasCount: allowPaidExtras ? customPaidExtras : 0, paidExtrasUnitPrice: Number(activeCommercial.extra_price_cents ?? 0) / 100, estimatedWeightGrams: activeCommercial.show_weight_estimate ? customWeight : undefined, createdAt: Date.now() }, storeSlug);
      refreshFloatingCart();
      setNotice(`${customKind === "mix" ? "Açaí + sorvete" : customKind === "sorvete" ? "Sorvete" : "Açaí"} personalizado adicionado ao carrinho.`);
      return;
    }
    if (mode === "milkshake") {
      addReadyProductMultiple(milkshakes, milkshakeQty, "milkshake");
      return;
    }

    if (mode === "bebida") {
      addReadyProductMultiple(bebidas, bebidaQty, "bebida");
      return;
    }

    if (mode === "outro") {
      addReadyProductMultiple(outros, outroQty, "outro");
      return;
    }

    if (mode === "combo") {
      addReadyProductMultiple(combos, comboQty, "combo");
      return;
    }

    if (!sizeId) {
      setNotice("Escolha o tamanho.");
      return;
    }

    if ((mode === "acai" || mode === "mix") && !acaiTypeId) {
      setNotice("Escolha o tipo de açaí.");
      return;
    }

    if ((mode === "sorvete" || mode === "mix") && sorveteSelected.length === 0) {
      setNotice("Escolha pelo menos 1 sabor de sorvete.");
      return;
    }

    const size = sizes.find((x) => x.id === sizeId);

    const item: CartItem = {
      id: makeId(),
      mode,

      sizeId,
      sizeLabel: size ? `${size.size_ml}ml` : "",
      price: size?.price ?? null,

      acaiTypeId,
      acaiTypeLabel: acaiTypes.find((x) => x.id === acaiTypeId)?.name || "",

      sorveteIds: sorveteSelected,
      sorveteLabels: sorveteSelected
        .map((id) => sorveteFlavors.find((x) => x.id === id)?.name)
        .filter(Boolean) as string[],

      extrasIds: extrasSelected,
      extrasLabels: extrasSelected
        .map((id) => extras.find((x) => x.id === id)?.name)
        .filter(Boolean) as string[],

      allowPaidExtras,
      paidExtrasCount,
      paidExtrasUnitPrice: extraPrice,

      createdAt: Date.now(),
    };

    addToCart(item, storeSlug);
    refreshFloatingCart();
    setNotice("Adicionado ao carrinho.");
  }

  if (loading) {
    return (
      <>
        <AppHeader />
        <main className="public-menu" style={ui.appBg}>
          <section style={ui.pageNarrow}>
            <div style={ui.section}>Carregando cardápio…</div>
          </section>
        </main>
      </>
    );
  }

  if (err) {
    return (
      <>
        <AppHeader />
        <main className="public-menu" style={ui.appBg}>
          <section style={ui.pageNarrow}>
            <div style={ui.section}>
              <h1 style={ui.title}>Cardápio</h1>
              <p style={{ color: "var(--danger)", marginTop: 10 }}>Erro: {err}</p>
            </div>
          </section>
        </main>
      </>
    );
  }

  return (
    <>
      <AppHeader />
      <Toast message={notice} actionLabel="Ver carrinho" onAction={() => { window.location.href = storePath(storeSlug, "/cart"); }} onDismiss={() => setNotice("")} />

      <main className="public-menu" style={ui.appBg}>
        <section className="public-menu__container" style={{ ...ui.pageNarrow, paddingBottom: cartCount > 0 ? 110 : 18 }}>
          <header className="public-menu__intro" style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <div><span className="eyebrow">Açaí Órion · Unidade {storeSlug}</span><h1>Escolha sua delícia</h1></div>
            <a className="menu-cart-link" href={storePath(storeSlug, "/cart")} style={{ textDecoration: "underline", fontSize: 14 }}>
              Ver carrinho
            </a>
          </header>
          <section className="surface checkout-store-context" aria-label="Unidade do seu pedido">
            <div className="checkout-store-context__heading">
              <span className="checkout-store-context__icon" aria-hidden="true">⌖</span>
              <div className="checkout-store-context__title">
                <span className="eyebrow">Unidade do seu pedido</span>
                <strong>{storeProfile?.name || storeSlug}</strong>
              </div>
            </div>
            {storeProfile ? <div className="checkout-store-context__details">
              <span className={`checkout-store-context__status ${storeProfile.is_open ? "is-open" : "is-closed"}`}><span aria-hidden="true">●</span>{storeProfile.status_message || (storeProfile.is_open ? "Pedidos abertos" : "Pedidos fechados no momento")}</span>
              <span className="checkout-store-context__address">{formatStoreAddress(storeProfile)}</span>
            </div> : null}
            <Link href="/" className="store-switch-link">Trocar unidade</Link>
          </section>
          <div className="menu-tabs">
            {availableModes.acai ? <button className={`menu-tab${mode === "acai" ? " is-active" : ""}`} onClick={() => setMode("acai")}>Açaí</button> : null}
            {availableModes.sorvete ? <button className={`menu-tab${mode === "sorvete" ? " is-active" : ""}`} onClick={() => setMode("sorvete")}>Sorvete</button> : null}
            {availableModes.mix ? <button className={`menu-tab${mode === "mix" ? " is-active" : ""}`} onClick={() => setMode("mix")}>Açaí + Sorvete</button> : null}
            {availableModes.milkshake ? <button className={`menu-tab${mode === "milkshake" ? " is-active" : ""}`} onClick={() => setMode("milkshake")}>Milkshake</button> : null}
            {availableModes.bebida ? <button className={`menu-tab${mode === "bebida" ? " is-active" : ""}`} onClick={() => setMode("bebida")}>Bebidas</button> : null}
            {availableModes.outro ? <button className={`menu-tab${mode === "outro" ? " is-active" : ""}`} onClick={() => setMode("outro")}>Outros</button> : null}
            {availableModes.combo ? <button className={`menu-tab${mode === "combo" ? " is-active" : ""}`} onClick={() => setMode("combo")}>Combos</button> : null}
          </div>

          {mode !== "milkshake" &&
          mode !== "bebida" &&
          mode !== "outro" &&
          mode !== "combo" && (
            <section style={ui.section}>
              <b style={{ color: "var(--text)" }}>1) Tamanho</b>
              <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                {sizes.map((s) => (
                  <ChoiceCard
                    key={s.id}
                    checked={sizeId === s.id}
                    onSelect={() => { setCustomOpen(false); setCustomValue(""); setExtrasSelected([]); setAllowPaidExtras(false); setPaidModalOpen(false); setPendingExtraId(null); setSizeId(s.id); }}
                    title={`${s.size_ml}ml`}
                    subtitle={
                      <>
                        {s.price != null ? `${money(Number(s.price))} • ` : ""}
                        até {s.extras_limit} adicionais
                        {s.description ? ` • ${s.description}` : ""}
                      </>
                    }
                    imageUrl={s.image_url}
                    onPreview={() => setPreview({ url: s.image_url!, title: `${s.size_ml}ml` })}
                    type="radio"
                    name="size"
                  />
                ))}
              </div>
              {((mode === "acai" && customModeEnabled("acai")) || (mode === "sorvete" && customModeEnabled("sorvete")) || (mode === "mix" && customModeEnabled("mix"))) ? <button type="button" className="custom-inline-trigger" onClick={() => openCustomMode(mode === "mix" ? "mix" : mode === "sorvete" ? "sorvete" : "acai")}>Prefere escolher outro valor?</button> : null}
            </section>
          )}

          {customOpen ? <>
            <section style={ui.section}>
              <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "start" }}><div><b>Monte sua delícia do seu jeito</b><p style={ui.subtitle}>{activeCommercial?.guidance_text || "Escolha o valor desejado e veja os adicionais incluídos."}</p></div><button type="button" className="custom-inline-close" onClick={closeCustomMode}>Voltar aos tamanhos</button></div>
               <label className="field">Valor desejado (R$)<input value={customValue} onChange={(event) => setCustomValue(event.target.value)} inputMode="decimal" placeholder="23,00" style={ui.input} aria-invalid={Boolean(customValueError)} /><span className="field-hint">Permitido por recipiente: {activeCommercial?.custom_min_cents != null ? money(activeCommercial.custom_min_cents / 100) : "—"} a {activeCommercial?.custom_max_cents != null ? money(activeCommercial.custom_max_cents / 100) : "sem limite"}.</span>{customValueError ? <span className="field-error" role="alert">{customValueError}</span> : null}</label>
               <p style={ui.subtitle}>Adicionais incluídos: <b>{customValueValid ? customIncluded : "—"}</b>{activeCommercial?.show_weight_estimate && customWeight ? <> • Peso aproximado: <b>{customWeight} g</b></> : null}</p>
              {customSuggestion && customCents > 0 ? <p style={{ ...ui.subtitle, color: "var(--warning)" }}>Por mais {money(customSuggestion.additionalCents / 100)}, você libera {customSuggestion.includedExtras} adicionais.</p> : null}
              {customKind === "acai" || customKind === "mix" ? <div className="menu-panel" style={ui.section}><b>Tipo de açaí</b><p style={ui.subtitle}>Escolha um tipo para o seu recipiente.</p><div style={{ display: "grid", gap: 10, marginTop: 12 }}>{acaiTypes.map((a) => <ChoiceCard key={a.id} checked={acaiTypeId === a.id} onSelect={() => setAcaiTypeId(a.id)} title={a.name} subtitle={a.description || undefined} imageUrl={a.image_url} onPreview={() => setPreview({ url: a.image_url!, title: a.name })} type="radio" name="custom-acai" />)}</div></div> : null}
              {customKind === "sorvete" || customKind === "mix" ? <div className="menu-panel" style={ui.section}><b>Sabores de sorvete</b><p style={ui.subtitle}>Escolha até {sorveteMaxChoices} sabores.</p><div style={{ display: "grid", gap: 10, marginTop: 12 }}>{sorveteFlavors.map((f) => <ChoiceCard key={f.id} checked={sorveteSelected.includes(f.id)} onSelect={() => toggleSorvete(f.id)} title={f.name} subtitle={f.description || undefined} imageUrl={f.image_url} onPreview={() => setPreview({ url: f.image_url!, title: f.name })} type="checkbox" />)}</div></div> : null}
              <ExtrasQuickNav groups={extraGroups} />
              {extraGroups.map((group) => <ExtrasGroup key={group.key} id={extraGroupAnchor(group.label)} title={group.label} items={group.items} selected={extrasSelected} onToggle={toggleExtra} onPreview={setPreview} />)}
              {customPaidExtras > 0 ? <p style={{ color: "var(--warning)" }}>Extras pagos: {customPaidExtras} × {money((activeCommercial?.extra_price_cents ?? 0) / 100)}</p> : null}
            </section>
          </> : null}

          {(mode === "acai" || mode === "mix") && !customOpen && (
            <section style={ui.section}>
              <b style={{ color: "var(--text)" }}>2) Tipo de Açaí</b>
              <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                {acaiTypes.map((a) => (
                  <ChoiceCard
                    key={a.id}
                    checked={acaiTypeId === a.id}
                    onSelect={() => setAcaiTypeId(a.id)}
                    title={a.name}
                    subtitle={a.description || undefined}
                    imageUrl={a.image_url}
                    onPreview={() => setPreview({ url: a.image_url!, title: a.name })}
                    type="radio"
                    name="acai"
                  />
                ))}
              </div>
            </section>
          )}

          {(mode === "sorvete" || mode === "mix") && !customOpen && (
            <section style={ui.section}>
              <b style={{ color: "var(--text)" }}>3) Sabores de Sorvete</b>
              <p style={{ ...ui.subtitle, marginTop: 8 }}>
                Você pode escolher até {sorveteMaxChoices} sabores.
              </p>

              <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
                {sorveteFlavors.map((f) => (
                  <ChoiceCard
                    key={f.id}
                    checked={sorveteSelected.includes(f.id)}
                    onSelect={() => toggleSorvete(f.id)}
                    title={f.name}
                    subtitle={f.description || undefined}
                    imageUrl={f.image_url}
                    onPreview={() => setPreview({ url: f.image_url!, title: f.name })}
                    type="checkbox"
                  />
                ))}
              </div>
            </section>
          )}

          {mode === "milkshake" && (
            <ReadyProductsQuantitySection
              title="1) Escolha seus Milkshakes"
              items={milkshakes}
              qtyMap={milkshakeQty}
              onMinus={(id) => changeQty(setMilkshakeQty, id, -1)}
              onPlus={(id) => changeQty(setMilkshakeQty, id, +1)}
              setPreview={setPreview}
              footerText="Você pode adicionar quantos milkshakes quiser."
            />
          )}

          {mode === "bebida" && (
            <ReadyProductsQuantitySection
              title="1) Escolha suas Bebidas"
              items={bebidas}
              qtyMap={bebidaQty}
              onMinus={(id) => changeQty(setBebidaQty, id, -1)}
              onPlus={(id) => changeQty(setBebidaQty, id, +1)}
              setPreview={setPreview}
            />
          )}

          {mode === "outro" && (
            <ReadyProductsQuantitySection
              title="1) Escolha os produtos"
              items={outros}
              qtyMap={outroQty}
              onMinus={(id) => changeQty(setOutroQty, id, -1)}
              onPlus={(id) => changeQty(setOutroQty, id, +1)}
              setPreview={setPreview}
            />
          )}

          {mode === "combo" && (
            <ReadyProductsQuantitySection
              title="1) Escolha os combos"
              items={combos}
              qtyMap={comboQty}
              onMinus={(id) => changeQty(setComboQty, id, -1)}
              onPlus={(id) => changeQty(setComboQty, id, +1)}
              setPreview={setPreview}
            />
          )}

          {mode !== "milkshake" &&
          mode !== "bebida" &&
          mode !== "outro" &&
          mode !== "combo" && !customOpen && (
            <section style={ui.section}>
              <b style={{ color: "var(--text)" }}>4) Adicionais</b>

              <div style={{ marginTop: 8, fontSize: 13, color: "var(--text-secondary)", lineHeight: 1.6 }}>
                {sizeId ? (
                  <>
                    <div>
                      Selecionados: <b>{extrasSelected.length}</b> (incluídos: {extrasLimit})
                    </div>
                    {allowPaidExtras && paidExtrasCount > 0 ? (
                      <div>
                        Extras pagos: <b>{paidExtrasCount}</b> (+{money(paidExtrasValue)})
                      </div>
                    ) : (
                      <div style={{ opacity: 0.82 }}>
                        Ao passar do limite, o sistema pergunta se você quer pagar extras (+{money(extraPrice)} cada).
                      </div>
                    )}
                  </>
                ) : (
                  <>Escolha um tamanho primeiro para liberar os adicionais.</>
                )}
              </div>

              <fieldset className="menu-addons-fieldset" style={{ border: "none", padding: 0, marginTop: 10 }} disabled={!sizeId}>
                <ExtrasQuickNav groups={extraGroups} />
                {extraGroups.map((group) => <ExtrasGroup key={group.key} id={extraGroupAnchor(group.label)} title={group.label} items={group.items} selected={extrasSelected} onToggle={toggleExtra} onPreview={setPreview} />)}
              </fieldset>

              {!allowPaidExtras && sizeId && extrasSelected.length >= extrasLimit ? (
                <p style={{ marginTop: 10, color: "#ffd56a" }}>
                  Limite atingido. Se você tentar marcar mais, o sistema vai perguntar se quer pagar extras.
                </p>
              ) : null}
            </section>
          )}

          <div className="menu-action-row" style={{ display: "flex", gap: 10, marginTop: 16 }}>
            <button onClick={handleAddToCart} style={{ ...ui.buttonPrimary, flex: 1 }}>
              Adicionar ao carrinho
            </button>

            <a
              href={storePath(storeSlug, "/cart")}
              style={{
                ...ui.buttonSecondary,
                flex: 1,
                textAlign: "center",
                textDecoration: "none",
              }}
            >
              Ir pro carrinho
            </a>
          </div>
        </section>
      </main>

      {cartReady && cartCount > 0 ? (
        <a
          href={storePath(storeSlug, "/cart")}
          className="floating-cart"
          style={{ maxWidth: "calc(100vw - 32px)" }}
        >
          <span className="floating-cart__icon">
            🛒
          </span>

          <span style={{ display: "grid", lineHeight: 1.2 }}>
            <span style={{ fontWeight: 900, fontSize: 14 }}>
              Ver carrinho
            </span>
            <span style={{ fontSize: 12, opacity: 0.95 }}>
              {cartCount} {cartCount === 1 ? "item" : "itens"} • {money(cartTotal)}
            </span>
          </span>
        </a>
      ) : null}

      {preview ? (
        <div className="preview-modal"
          onClick={() => setPreview(null)}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.8)",
            display: "grid",
            placeItems: "center",
            padding: 18,
            zIndex: 9999,
          }}
        >
          <div className="preview-modal__body"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 560,
              background: "linear-gradient(135deg, rgba(38,16,60,0.98), rgba(17,11,26,0.98))",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 20,
              overflow: "hidden",
              boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center", padding: 14 }}>
              <b style={{ color: "#fff" }}>{preview.title}</b>
              <button onClick={() => setPreview(null)} style={ui.buttonGhost}>
                X
              </button>
            </div>

            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={preview.url} alt={preview.title} style={{ width: "100%", height: "auto", display: "block" }} />
          </div>
        </div>
      ) : null}

      {paidModalOpen ? (
        <div className="preview-modal"
          onClick={confirmPaidExtrasNo}
          style={{
            position: "fixed",
            inset: 0,
            background: "rgba(0,0,0,0.82)",
            display: "grid",
            placeItems: "center",
            padding: 18,
            zIndex: 10000,
          }}
        >
          <div className="preview-modal__body"
            onClick={(e) => e.stopPropagation()}
            style={{
              width: "100%",
              maxWidth: 520,
              background: "linear-gradient(135deg, rgba(38,16,60,0.98), rgba(17,11,26,0.98))",
              border: "1px solid rgba(255,255,255,0.08)",
              borderRadius: 20,
              padding: 16,
              boxShadow: "0 20px 50px rgba(0,0,0,0.35)",
            }}
          >
            <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
              <b style={{ color: "#fff" }}>Limite atingido</b>
              <button onClick={confirmPaidExtrasNo} style={ui.buttonGhost}>
                X
              </button>
            </div>

            <p style={{ color: "#ece1ff", marginTop: 12, lineHeight: 1.5 }}>
              Você já selecionou <b>{extrasSelected.length}</b> adicionais (incluídos: <b>{includedExtrasForMount}</b>).
              <br />
              Quer adicionar mais? Cada extra custa <b>{money(extraPrice)}</b>.
            </p>

            <div style={{ display: "grid", gap: 8, marginTop: 14 }}>
              <button onClick={confirmPaidExtrasNo} style={ui.buttonSecondary}>
                Não, manter só os incluídos
              </button>
              <button onClick={confirmPaidExtrasYes} style={ui.buttonPrimary}>
                Sim, quero pagar extras (+{money(extraPrice)} cada)
              </button>
            </div>

            <p style={{ color: "#d8cfff", fontSize: 12, marginTop: 10 }}>
              Isso evita confusão no final.
            </p>
          </div>
        </div>
      ) : null}
    </>
  );
}

function formatStoreAddress(store: StorePublic) {
  const parts = [store.address_street && `${store.address_street}${store.address_number ? `, ${store.address_number}` : ""}`, store.address_neighborhood, store.address_city].filter(Boolean);
  return parts.join(" · ") || store.address || "Confira a unidade no checkout";
}

function ReadyProductsQuantitySection({
  title,
  items,
  qtyMap,
  onMinus,
  onPlus,
  setPreview,
  footerText,
}: {
  title: string;
  items: Product[];
  qtyMap: Record<string, number>;
  onMinus: (id: string) => void;
  onPlus: (id: string) => void;
  setPreview: (v: { url: string; title: string } | null) => void;
  footerText?: string;
}) {
  return (
    <section className="menu-panel" style={ui.section}>
              <b style={{ color: "var(--text)" }}>{title}</b>

      <div style={{ display: "grid", gap: 10, marginTop: 12 }}>
        {items.map((item) => (
          <QuantityCard
            key={item.id}
            title={item.name}
            subtitle={
              <>
                {item.size_ml ? `${item.size_ml}ml • ` : ""}
                {item.price != null ? `${money(Number(item.price))}` : ""}
                {item.description ? ` • ${item.description}` : ""}
              </>
            }
            qty={qtyMap[item.id] || 0}
            onMinus={() => onMinus(item.id)}
            onPlus={() => onPlus(item.id)}
            imageUrl={item.image_url}
            onPreview={() => setPreview({ url: item.image_url!, title: item.name })}
          />
        ))}
      </div>

      {footerText ? <p style={{ ...ui.subtitle, marginTop: 10 }}>{footerText}</p> : null}
    </section>
  );
}

function ChoiceCard({
  checked,
  onSelect,
  title,
  subtitle,
  imageUrl,
  onPreview,
  type,
  name,
}: {
  checked: boolean;
  onSelect: () => void;
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  imageUrl?: string | null;
  onPreview?: () => void;
  type: "radio" | "checkbox";
  name?: string;
}) {
  return (
    <div
      className={`menu-choice${checked ? " is-selected" : ""}`}
      style={{
        display: "flex",
        gap: 10,
        alignItems: "center",
        justifyContent: "space-between",
        border: checked ? "1px solid rgba(187,134,252,0.8)" : "1px solid rgba(255,255,255,0.08)",
        borderRadius: 16,
        padding: 12,
        background: checked
          ? "linear-gradient(135deg, rgba(168,85,247,0.18), rgba(255,255,255,0.03))"
          : "rgba(255,255,255,0.03)",
      }}
    >
      <div style={{ flex: 1 }}>
        {type === "radio" ? (
          <RadioPill
            checked={checked}
            onChange={onSelect}
            name={name}
            label={
              <span>
                <div style={{ fontWeight: 700 }}>{title}</div>
                {subtitle ? (
                  <div style={{ marginTop: 4, fontSize: 13, color: "#ded1f6" }}>{subtitle}</div>
                ) : null}
              </span>
            }
          />
        ) : (
          <CheckPill
            checked={checked}
            onChange={onSelect}
            label={
              <span>
                <div style={{ fontWeight: 700 }}>{title}</div>
                {subtitle ? (
                  <div style={{ marginTop: 4, fontSize: 13, color: "#ded1f6" }}>{subtitle}</div>
                ) : null}
              </span>
            }
          />
        )}
      </div>

      {imageUrl ? (
        <Thumb
          url={imageUrl}
          title={String(typeof title === "string" ? title : "foto")}
          onOpen={onPreview!}
        />
      ) : null}
    </div>
  );
}

function QuantityCard({
  title,
  subtitle,
  qty,
  onMinus,
  onPlus,
  imageUrl,
  onPreview,
}: {
  title: React.ReactNode;
  subtitle?: React.ReactNode;
  qty: number;
  onMinus: () => void;
  onPlus: () => void;
  imageUrl?: string | null;
  onPreview?: () => void;
}) {
  return (
    <div
      className={`menu-quantity${qty > 0 ? " is-selected" : ""}`}
      style={{
        display: "flex",
        gap: 10,
        alignItems: "center",
        justifyContent: "space-between",
        border: qty > 0 ? "1px solid rgba(187,134,252,0.8)" : "1px solid rgba(255,255,255,0.08)",
        borderRadius: 16,
        padding: 12,
        background: qty > 0
          ? "linear-gradient(135deg, rgba(168,85,247,0.18), rgba(255,255,255,0.03))"
          : "rgba(255,255,255,0.03)",
      }}
    >
      <div style={{ flex: 1, color: "var(--text)" }}>
        <div style={{ fontWeight: 700 }}>{title}</div>
        {subtitle ? (
          <div style={{ marginTop: 4, fontSize: 13, color: "#ded1f6" }}>{subtitle}</div>
        ) : null}
      </div>

      <div style={{ display: "flex", alignItems: "center", gap: 10 }}>
        {imageUrl ? (
          <Thumb
            url={imageUrl}
            title={String(typeof title === "string" ? title : "foto")}
            onOpen={onPreview!}
          />
        ) : null}

        <div
          style={{
            display: "flex",
            alignItems: "center",
            gap: 8,
            background: "rgba(255,255,255,0.05)",
            border: "1px solid rgba(255,255,255,0.08)",
            borderRadius: 999,
            padding: "6px 8px",
          }}
        >
          <button type="button" onClick={onMinus} style={qtyButtonStyle}>
            −
          </button>
          <span style={{ minWidth: 18, textAlign: "center", color: "var(--text)", fontWeight: 800 }}>
            {qty}
          </span>
          <button type="button" onClick={onPlus} style={qtyButtonStyle}>
            +
          </button>
        </div>
      </div>
    </div>
  );
}

function ExtrasQuickNav({ groups }: { groups: ExtraGroup[] }) {
  if (!groups.length) return null;

  return (
    <nav id="extras-quick-nav" className="extras-quick-nav" aria-label="Navegação rápida dos adicionais">
      <span className="extras-quick-nav__label">Encontre seus adicionais:</span>
      <div className="extras-quick-nav__links">
        {groups.map((group) => (
          <a key={group.key} href={`#${extraGroupAnchor(group.label)}`} className="extras-quick-nav__link">
            {group.label}
          </a>
        ))}
      </div>
    </nav>
  );
}

function ExtrasGroup({
  id,
  title,
  items,
  selected,
  onToggle,
  onPreview,
}: {
  id?: string;
  title: string;
  items: Product[];
  selected: string[];
  onToggle: (id: string) => void;
  onPreview: (v: { url: string; title: string } | null) => void;
}) {
  if (!items.length) return null;

  return (
    <section id={id} className="extras-group" style={{ marginTop: 14 }}>
      <b style={{ fontSize: 14, color: "var(--text)" }}>{title}</b>

      <div style={{ display: "grid", gap: 10, marginTop: 8 }}>
        {items.map((e) => (
          <div className={`menu-choice${selected.includes(e.id) ? " is-selected" : ""}`}
            key={e.id}
            style={{
              display: "flex",
              gap: 10,
              alignItems: "center",
              justifyContent: "space-between",
              border: selected.includes(e.id)
                ? "1px solid rgba(187,134,252,0.8)"
                : "1px solid rgba(255,255,255,0.08)",
              borderRadius: 16,
              padding: 12,
              background: selected.includes(e.id)
                ? "linear-gradient(135deg, rgba(168,85,247,0.18), rgba(255,255,255,0.03))"
                : "rgba(255,255,255,0.03)",
            }}
          >
            <div style={{ flex: 1 }}>
              <CheckPill
                checked={selected.includes(e.id)}
                onChange={() => onToggle(e.id)}
                label={
                  <span>
                    <div style={{ fontWeight: 700 }}>{e.name}</div>
                    {e.description ? (
                      <div style={{ marginTop: 4, fontSize: 13, color: "#ded1f6" }}>{e.description}</div>
                    ) : null}
                  </span>
                }
              />
            </div>

            {e.image_url ? (
              <Thumb url={e.image_url} title={e.name} onOpen={() => onPreview({ url: e.image_url!, title: e.name })} />
            ) : null}
          </div>
        ))}
      </div>
      <a className="extras-group__back" href="#extras-quick-nav">Voltar aos atalhos</a>
    </section>
  );
}

function Thumb({ url, title, onOpen }: { url: string; title: string; onOpen: () => void }) {
  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={`Ver foto de ${title}`}
      style={{
        width: 46,
        height: 46,
        borderRadius: 14,
        overflow: "hidden",
        border: "1px solid rgba(255,255,255,0.1)",
        padding: 0,
        flexShrink: 0,
        background: "transparent",
        cursor: "pointer",
      }}
    >
      {/* eslint-disable-next-line @next/next/no-img-element */}
      <img src={url} alt={title} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
    </button>
  );
}

const qtyButtonStyle: React.CSSProperties = {
  width: 28,
  height: 28,
  borderRadius: 999,
  border: "1px solid rgba(255,255,255,0.12)",
  background: "rgba(255,255,255,0.06)",
  color: "#fff",
  fontSize: 18,
  fontWeight: 900,
  cursor: "pointer",
  lineHeight: 1,
  display: "grid",
  placeItems: "center",
};
