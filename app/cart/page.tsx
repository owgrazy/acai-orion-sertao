"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { usePathname } from "next/navigation";
import Link from "next/link";
import { supabase } from "@/lib/supabaseClient";
import AppHeader from "@/components/AppHeader";
import {
  buildWhatsAppText,
  cartTotalValue,
  clearCart,
  getCart,
  itemExtrasPaidValue,
  itemTotalValue,
  displayLabels,
  money,
  CART_UPDATED_EVENT_NAME,
  mergeGuestCartIntoAccount,
  normalizePhoneBR,
  addToCart,
  removeFromCart,
  setCart,
  setCartIdentity,
  type CartItem,
} from "@/lib/cart";
import { isStoreOpen } from "@/lib/store";
import { makeId } from "@/lib/id";
import { ui } from "@/lib/ui";
import { createOrderAction } from "./actions";
import { saveAddressAction } from "@/app/account/actions";
import { getStoreSlugFromPathname, storePath } from "@/lib/store-client";
import { ConfirmDialog, Toast } from "@/components/ui/Toast";

type DeliveryArea = {
  id: string;
  name: string;
  fee: number;
  is_active: boolean;
  sort_order: number;
};

type Fulfillment = "delivery" | "pickup";
type SavedAddress = { id: string; label: string; street: string; number: string; neighborhood: string; complement: string | null; reference: string | null };
type StorePublic = { name: string; address: string | null; address_street: string | null; address_number: string | null; address_neighborhood: string | null; address_city: string | null; whatsapp: string | null; is_open: boolean; public_ordering_enabled: boolean; status_message?: string | null };

type CartGroup = {
  key: string;
  label: string;
  items: CartItem[];
  quantity: number;
  unitValue: number;
  subtotal: number;
};

export default function CartPage() {
  const pathname = usePathname();
  const storeSlug = getStoreSlugFromPathname(pathname);
  const [items, setItems] = useState<CartItem[]>([]);
  const [fulfillment, setFulfillment] = useState<Fulfillment>("delivery");

  const [areasLoading, setAreasLoading] = useState(true);
  const [areasErr, setAreasErr] = useState("");
  const [areas, setAreas] = useState<DeliveryArea[]>([]);
  const [areaId, setAreaId] = useState("");

  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [address, setAddress] = useState("");
  const [savedAddresses, setSavedAddresses] = useState<SavedAddress[]>([]);
  const [storeProfile, setStoreProfile] = useState<StorePublic | null>(null);
  const [isLogged, setIsLogged] = useState(false);
  const [cartReady, setCartReady] = useState(false);
  const [saveNewAddress, setSaveNewAddress] = useState(false);
  const [payment, setPayment] = useState<"Pix" | "Cartão" | "Dinheiro">("Pix");
  const [changeFor, setChangeFor] = useState("");

  const [sending, setSending] = useState(false);
  const [notice, setNotice] = useState("");
  const [whatsappUrl, setWhatsappUrl] = useState("");
  const [completedOrder, setCompletedOrder] = useState<{ orderCode: string; trackingLink: string } | null>(null);
  const [pendingGroup, setPendingGroup] = useState<CartGroup | null>(null);
  const [clearConfirmOpen, setClearConfirmOpen] = useState(false);
  const [switchConfirmOpen, setSwitchConfirmOpen] = useState(false);
  const idempotencyKeyRef = useRef<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    const load = async () => {
      const [{ data: publicData }, { data: authData }] = await Promise.all([
        supabase.rpc("get_store_profile_public", { p_slug: storeSlug }),
        supabase.auth.getUser(),
      ]);
      if (cancelled) return;
      const publicProfile = (Array.isArray(publicData) ? publicData[0] : publicData) as StorePublic | null;
      if (publicProfile) setStoreProfile(publicProfile);
      const user = authData?.user;
      if (user) {
        mergeGuestCartIntoAccount(storeSlug, user.id);
        setIsLogged(true);
        const { data: profile } = await supabase.from("profiles").select("full_name, phone").eq("id", user.id).maybeSingle();
        if (profile?.full_name) setName(profile.full_name);
        if (profile?.phone) setPhone(profile.phone);
        const { data: addresses } = await supabase.from("saved_addresses").select("id,label,street,number,neighborhood,complement,reference").order("created_at", { ascending: false });
        setSavedAddresses((addresses ?? []) as SavedAddress[]);
      } else {
        setCartIdentity(null);
        setIsLogged(false);
        setSavedAddresses([]);
      }
      setItems(getCart(storeSlug));
      setCartReady(true);
    };
    const timer = window.setTimeout(() => void load(), 0);
    const onCartUpdated = () => setItems(getCart(storeSlug));
    const { data: { subscription } } = supabase.auth.onAuthStateChange((_event: string, session: { user: { id: string } } | null) => {
      window.setTimeout(() => {
        if (session?.user) mergeGuestCartIntoAccount(storeSlug, session.user.id);
        else setCartIdentity(null);
        void load();
      }, 0);
    });
    window.addEventListener(CART_UPDATED_EVENT_NAME, onCartUpdated);
    window.addEventListener("storage", onCartUpdated);
    return () => { cancelled = true; window.clearTimeout(timer); subscription.unsubscribe(); window.removeEventListener(CART_UPDATED_EVENT_NAME, onCartUpdated); window.removeEventListener("storage", onCartUpdated); };
  }, [storeSlug]);

  const loadAreas = useCallback(async () => {
    setAreasLoading(true);
    setAreasErr("");

    const { data, error } = await supabase.rpc("get_store_delivery_areas", { p_slug: storeSlug });

    setAreasLoading(false);

    if (error) {
      setAreasErr(error.message);
      return;
    }

    const list = (data || []) as DeliveryArea[];
    setAreas(
      list.map((x) => ({
        ...x,
        fee: Number(x.fee || 0),
      }))
    );
  }, [storeSlug]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void loadAreas(); }, 0);
    return () => window.clearTimeout(timer);
  }, [loadAreas]);

  useEffect(() => {
    if (fulfillment === "pickup") {
      setAreaId("");
      setAddress("");
    }
  }, [fulfillment]);

  function refreshCart() {
    setItems(getCart(storeSlug));
  }

  function chooseSavedAddress(saved: SavedAddress) {
    setAddress(`${saved.street}, ${saved.number}, ${saved.neighborhood}${saved.complement ? `, ${saved.complement}` : ""}${saved.reference ? ` — ${saved.reference}` : ""}`);
    const match = areas.find((area) => area.name.trim().toLocaleLowerCase("pt-BR") === saved.neighborhood.trim().toLocaleLowerCase("pt-BR"));
    setAreaId(match?.id || "");
    if (!match) setNotice("Esse endereço não está disponível para entrega nesta unidade. Escolha outro bairro ou retire no local.");
  }

  function addOneToGroup(group: CartGroup) {
    const base = group.items[0];
    if (!base) return;

    const cloned: CartItem = {
      ...base,
      id: makeId(),
      createdAt: Date.now(),
    };

    addToCart(cloned, storeSlug);
    refreshCart();
  }

  function removeOneFromGroup(group: CartGroup) {
    const first = group.items[0];
    if (!first) return;

    removeFromCart(first.id, storeSlug);
    refreshCart();
  }

  function removeGroup(group: CartGroup) {
    setPendingGroup(group);
  }

  function confirmRemoveGroup() {
    if (!pendingGroup) return;
    const group = pendingGroup;
    group.items.forEach((it) => removeFromCart(it.id, storeSlug));
    refreshCart();
    setPendingGroup(null);
  }

  const groupedItems = useMemo<CartGroup[]>(() => {
    const map = new Map<string, CartItem[]>();

    for (const item of items) {
      const key = buildGroupKey(item);
      const arr = map.get(key) || [];
      arr.push(item);
      map.set(key, arr);
    }

    return Array.from(map.entries()).map(([key, groupItems]) => {
      const first = groupItems[0];
      const quantity = groupItems.length;
      const unitValue = itemTotalValue(first);
      const subtotal = groupItems.reduce((acc, it) => acc + itemTotalValue(it), 0);

      return {
        key,
        label: groupLabel(first),
        items: groupItems,
        quantity,
        unitValue,
        subtotal,
      };
    });
  }, [items]);

  const selectedArea = useMemo(() => areas.find((a) => a.id === areaId), [areas, areaId]);
  const deliveryFee = fulfillment === "delivery" ? selectedArea?.fee ?? 0 : 0;

  const itemsTotal = useMemo(() => cartTotalValue(items), [items]);
  const grandTotal = itemsTotal + deliveryFee;

  const phoneDigits = useMemo(() => normalizePhoneBR(phone), [phone]);

  const isValid = useMemo(() => {
    if (items.length === 0) return false;
    if (!name.trim()) return false;
    if (phoneDigits.length < 10) return false;
    if (!payment) return false;

    if (fulfillment === "delivery") {
      if (!areaId) return false;
      if (!address.trim()) return false;
    }

    if (payment === "Dinheiro" && changeFor.trim()) {
      const n = Number(changeFor.replace(",", "."));
      if (!isFinite(n) || n <= 0) return false;
    }

    return true;
  }, [items.length, name, phoneDigits.length, payment, fulfillment, areaId, address, changeFor]);

  async function saveOrderAndSendWhatsApp() {
    if (!isValid) {
      setNotice("Preencha nome, telefone, pagamento e, para entrega, bairro e endereço.");
      return;
    }

    setSending(true);
    // Reserve a browser window while the click still has transient user
    // activation. The order request can take as long as it needs afterwards.
    let whatsappWindow: Window | null = null;
    try {
      whatsappWindow = window.open("about:blank", "_blank");
      if (whatsappWindow) whatsappWindow.opener = null;
    } catch { whatsappWindow = null; }

    const { data: store } = await supabase.from("stores").select("name,whatsapp").eq("slug", storeSlug).maybeSingle();
    const waNum = normalizePhoneBR(store?.whatsapp || "");
    if (!waNum) {
      whatsappWindow?.close();
      setSending(false);
      setNotice("O WhatsApp desta unidade ainda não foi configurado no painel administrativo.");
      return;
    }

    const storeOpen = await isStoreOpen(storeSlug);
    if (!storeOpen) {
      whatsappWindow?.close();
      setSending(false);
      setNotice("A loja está fechada no momento.");
      return;
    }

    try {
      const submittedItemIds = new Set(items.map((item) => item.id));
      if (!idempotencyKeyRef.current) idempotencyKeyRef.current = crypto.randomUUID();
      const bairroName = fulfillment === "delivery" ? selectedArea?.name || "" : "";
      const addr = fulfillment === "delivery" ? address.trim() : "";

      const payload = {
        customerName: name.trim(),
        customerPhone: phoneDigits,
        fulfillment,
        deliveryAreaId: fulfillment === "delivery" ? areaId : null,
        address: fulfillment === "delivery" ? addr : null,
        payment,
        changeFor: payment === "Dinheiro" ? (changeFor.trim() || null) : null,
        idempotencyKey: idempotencyKeyRef.current,
        items: items.map((item) => ({
          mode: item.mode,
          sizeId: item.sizeId || null,
          acaiTypeId: item.acaiTypeId || null,
          sorveteIds: item.sorveteIds || [],
          extrasIds: item.extrasIds || [],
          readyProductId: item.milkshakeFlavorId || null,
          customValueCents: item.customValueCents ?? null,
          customKind: item.customKind ?? null,
          commercialConfigId: item.commercialConfigId ?? null,
        })),
      };

      const result = await createOrderAction(payload, storeSlug);
      if (!result.ok) {
        whatsappWindow?.close();
        setNotice(`Não foi possível salvar o pedido: ${result.error}`);
        return;
      }

      // The server has confirmed the order. Remove only the snapshot sent in
      // this attempt, preserving anything added while it was being processed.
      const remainingItems = getCart(storeSlug).filter((item) => !submittedItemIds.has(item.id));
      setCart(remainingItems, storeSlug);
      setItems(remainingItems);
      idempotencyKeyRef.current = null;

      if (saveNewAddress && fulfillment === "delivery") {
        try {
          await saveAddressAction(storeSlug, { label: "Último endereço", street: addr, number: "s/n", neighborhood: bairroName, isDefault: false });
        } catch {
          setNotice("Pedido registrado. Não foi possível salvar o endereço para próximos pedidos.");
        }
      }

      const authoritativeItems = result.order.items as CartItem[];
      const orderId = result.order.id;
      const trackingCode = result.order.tracking_code;
      const orderCode = result.order.order_code || orderId;

      const trackingLink = `${window.location.origin}/p/${trackingCode}`;

      const text = buildWhatsAppText({
        items: authoritativeItems,
        customerName: name.trim(),
        customerPhone: phoneDigits,
        fulfillment,
        bairro: bairroName,
        deliveryFee: result.order.delivery_fee,
        address: addr,
        payment,
        changeFor: payment === "Dinheiro" ? changeFor : undefined,
        orderCode,
        trackingLink,
        storeName: store?.name || storeSlug,
      });

      const url = `https://wa.me/${waNum}?text=${encodeURIComponent(text)}`;
      setWhatsappUrl(url);
      setCompletedOrder({ orderCode, trackingLink });
      setAreaId("");
      if (whatsappWindow && !whatsappWindow.closed) {
        whatsappWindow.location.href = url;
      } else {
        // A same-tab navigation is not a popup and remains the most reliable
        // fallback when the browser refused the pre-opened window.
        window.location.assign(url);
      }
      return;
    } catch (error: unknown) {
      whatsappWindow?.close();
      setNotice(`Não foi possível enviar o pedido: ${error instanceof Error ? error.message : "erro desconhecido"}`);
    } finally {
      setSending(false);
    }
  }

  return (
    <>
      <AppHeader />
      <Toast message={notice} onDismiss={() => setNotice("")} />
      <ConfirmDialog open={switchConfirmOpen} title="Trocar de unidade" message="Cada unidade possui seu próprio cardápio, preços e condições de entrega. Seu carrinho atual ficará salvo nesta unidade." confirmLabel="Continuar para unidades" onConfirm={() => { setSwitchConfirmOpen(false); window.location.href = "/"; }} onCancel={() => setSwitchConfirmOpen(false)} />
      <ConfirmDialog open={Boolean(pendingGroup)} title="Remover item do carrinho" message={pendingGroup ? `Remover \"${pendingGroup.label}\" do carrinho?` : ""} confirmLabel="Remover" destructive onConfirm={confirmRemoveGroup} onCancel={() => setPendingGroup(null)} />
      <ConfirmDialog open={clearConfirmOpen} title="Limpar carrinho" message="Todos os itens desta unidade serão removidos." confirmLabel="Limpar" destructive onConfirm={() => { clearCart(storeSlug); idempotencyKeyRef.current = null; refreshCart(); setClearConfirmOpen(false); }} onCancel={() => setClearConfirmOpen(false)} />

      <main style={ui.appBg}>
        <section style={ui.pageNarrow}>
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
            <Link href="/" className="store-switch-link" onClick={(event) => { if (items.length > 0) { event.preventDefault(); setSwitchConfirmOpen(true); } }}>Trocar unidade</Link>
          </section>
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 10 }}>
            <h1 style={ui.title}>Carrinho</h1>
            <a href={storePath(storeSlug, "/menu")} style={{ textDecoration: "underline", fontSize: 14, color: "var(--primary)" }}>
              Voltar ao menu
            </a>
          </header>

          {completedOrder ? (
            <section className="surface" style={{ ...ui.section, display: "grid", gap: 12 }} aria-live="polite">
              <span className="eyebrow">Pedido registrado</span>
              <h2 style={{ margin: 0, fontFamily: "var(--font-display)" }}>Recebemos seu pedido.</h2>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>O pedido <strong>{completedOrder.orderCode}</strong> foi salvo. A mensagem do WhatsApp é enviada separadamente por você.</p>
              <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>
                <a className="btn btn--primary" href={completedOrder.trackingLink}>Acompanhar pedido</a>
                {whatsappUrl ? <a className="btn btn--secondary" href={whatsappUrl} target="_blank" rel="noreferrer">Abrir WhatsApp novamente</a> : null}
                <Link className="btn btn--ghost" href={storePath(storeSlug, "/menu")}>Voltar ao cardápio</Link>
              </div>
            </section>
          ) : <>
          {!cartReady ? (
            <section style={ui.section}>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>Carregando carrinho…</p>
            </section>
          ) : items.length === 0 ? (
            <section style={ui.section}>
              <p style={{ margin: 0, color: "var(--text-secondary)" }}>Carrinho vazio.</p>
            </section>
          ) : (
            <div style={{ display: "grid", gap: 10, marginTop: 14 }}>
              {groupedItems.map((group, idx) => (
                <div key={group.key} style={ui.card}>
                  <div style={{ display: "flex", justifyContent: "space-between", gap: 10, alignItems: "start", flexWrap: "wrap" }}>
                    <div>
                      <b style={{ color: "var(--text)" }}>
                        {idx + 1}) {group.label}
                      </b>

                      <div style={{ marginTop: 10, fontSize: 14, lineHeight: 1.65, color: "var(--text-secondary)" }}>
                        <div><b>Quantidade:</b> {group.quantity}</div>
                        <div><b>Unitário:</b> {money(group.unitValue)}</div>
                        <div><b>Subtotal:</b> {money(group.subtotal)}</div>
                        <div style={{ marginTop: 8 }}>{renderItemDetails(group.items[0])}</div>
                      </div>
                    </div>

                    <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
                      <button onClick={() => removeOneFromGroup(group)} style={qtyBtn}>−</button>
                      <span style={{ color: "var(--text)", fontWeight: 800, minWidth: 24, textAlign: "center" }}>
                        {group.quantity}
                      </span>
                      <button onClick={() => addOneToGroup(group)} style={qtyBtn}>+</button>
                      <button onClick={() => removeGroup(group)} style={{ ...ui.buttonGhost, marginLeft: 6 }}>
                        Remover tudo
                      </button>
                    </div>
                  </div>
                </div>
              ))}
            </div>
          )}

          <section style={ui.section}>
            <b style={{ color: "var(--text)" }}>Como você quer receber?</b>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 8, marginTop: 12 }}>
              <button
                onClick={() => setFulfillment("delivery")}
                style={fulfillmentButton(fulfillment === "delivery")}
              >
                Entrega
              </button>

              <button
                onClick={() => setFulfillment("pickup")}
                style={fulfillmentButton(fulfillment === "pickup")}
              >
                Retirada
              </button>
            </div>

            {fulfillment === "pickup" ? (
              <p style={{ marginTop: 10, color: "var(--text-secondary)", fontSize: 13 }}>
                Retirada no local. Taxa: <b>{money(0)}</b>
              </p>
            ) : null}
          </section>

          {fulfillment === "delivery" ? (
            <section style={ui.section}>
              <b style={{ color: "var(--text)" }}>Entrega</b>

              {areasErr ? <p style={{ color: "var(--danger)", marginTop: 10 }}>Erro bairros: {areasErr}</p> : null}

                <label className="field" style={{ marginTop: 12 }}>
                Bairro
                <select
                  value={areaId}
                  onChange={(e) => setAreaId(e.target.value)}
                  style={ui.input}
                  disabled={areasLoading || areas.length === 0}
                >
                  <option value="">{areasLoading ? "Carregando..." : "Selecione o bairro"}</option>
                  {areas.map((a) => (
                    <option key={a.id} value={a.id}>
                      {a.name} ({money(a.fee)})
                    </option>
                  ))}
                </select>
              </label>

              <div style={{ marginTop: 8, fontSize: 13, color: "var(--text-secondary)" }}>
                Taxa: <b>{money(deliveryFee)}</b>
              </div>

              <label className="field" style={{ marginTop: 12 }}>
                Endereço (rua + número + referência)
                {savedAddresses.length ? <select defaultValue="" onChange={(event) => { const selected = savedAddresses.find((item) => item.id === event.target.value); if (selected) chooseSavedAddress(selected); }} style={ui.input}><option value="">Usar endereço salvo…</option>{savedAddresses.map((item) => <option key={item.id} value={item.id}>{item.label} — {item.street}, {item.number}</option>)}</select> : null}
                <input value={address} onChange={(e) => setAddress(e.target.value)} style={ui.input} />
                <label style={{ color: "var(--text-secondary)", fontSize: 13 }}><input type="checkbox" checked={saveNewAddress} onChange={(event) => setSaveNewAddress(event.target.checked)} /> Salvar este endereço para próximos pedidos</label>
              </label>
            </section>
          ) : null}

          <section style={ui.section}>
            {!isLogged ? <div className="checkout-account-prompt"><b>Já possui uma conta?</b><span>Entre para utilizar seus dados e endereços salvos.</span><a className="btn btn--secondary" href={`${storePath(storeSlug, "/login")}?returnTo=${encodeURIComponent(storePath(storeSlug, "/cart"))}`}>Entrar na minha conta</a><span className="muted">Ou continue seu pedido sem cadastro.</span></div> : null}
            <b style={{ color: "var(--text)" }}>Seus dados</b>

            <label className="field" style={{ marginTop: 12 }}>
              Nome
              <input value={name} onChange={(e) => setName(e.target.value)} style={ui.input} />
            </label>

            <label className="field" style={{ marginTop: 12 }}>
              Telefone / WhatsApp
              <input
                value={phone}
                onChange={(e) => setPhone(e.target.value)}
                placeholder="Ex: (85) 9 9999-9999"
                style={ui.input}
              />
            </label>

            <div style={{ marginTop: 8, fontSize: 12, color: "var(--text-secondary)" }}>
              Você digitou: <b>{phoneDigits || "-"}</b>
            </div>
          </section>

          <section style={ui.section}>
            <b style={{ color: "var(--text)" }}>Pagamento</b>

            <label className="field" style={{ marginTop: 12 }}>
              Forma de pagamento
              <select value={payment} onChange={(e) => setPayment(e.target.value as "Pix" | "Cartão" | "Dinheiro")} style={ui.input}>
                <option value="Pix">Pix</option>
                <option value="Cartão">Cartão</option>
                <option value="Dinheiro">Dinheiro</option>
              </select>
            </label>

            {payment === "Dinheiro" ? (
              <label className="field" style={{ marginTop: 12 }}>
                Troco para quanto? (opcional)
                <input value={changeFor} onChange={(e) => setChangeFor(e.target.value)} style={ui.input} />
              </label>
            ) : null}
          </section>

          <section style={ui.section}>
            <b style={{ color: "var(--text)" }}>Resumo</b>

            <div style={{ marginTop: 10, lineHeight: 1.7, color: "var(--text-secondary)" }}>
              <div>Total itens: <b>{money(itemsTotal)}</b></div>
              <div>Taxa: <b>{money(deliveryFee)}</b></div>
              <div>Total final: <b>{money(grandTotal)}</b></div>
            </div>
          </section>

          <div style={{ display: "grid", gap: 10, marginTop: 16, paddingBottom: 24 }}>
            <button
              onClick={saveOrderAndSendWhatsApp}
              disabled={!isValid || sending}
              style={{
                ...ui.buttonPrimary,
                opacity: !isValid || sending ? 0.6 : 1,
                cursor: !isValid || sending ? "not-allowed" : "pointer",
              }}
            >
              {sending ? "Registrando pedido…" : `Finalizar pedido no ${storeProfile?.name || storeSlug} pelo WhatsApp`}
            </button>

            <p style={{ margin: 0, fontSize: 12, color: "var(--text-secondary)" }}>O pedido é registrado com segurança antes de abrir o WhatsApp da unidade.</p>
            {whatsappUrl ? <a className="btn btn--secondary" href={whatsappUrl} target="_blank" rel="noreferrer">Reenviar mensagem do mesmo pedido</a> : null}

            {!isValid ? (
              <p style={{ margin: 0, fontSize: 12, color: "var(--text-secondary)" }}>
                Preencha: <b>Nome</b>, <b>Telefone</b>, <b>Pagamento</b>. E se for <b>Entrega</b>: <b>Bairro</b> e <b>Endereço</b>.
              </p>
            ) : null}

            <button
              onClick={() => setClearConfirmOpen(true)}
              style={ui.buttonSecondary}
            >
              Limpar carrinho
            </button>
          </div>
          </>}
        </section>
      </main>
    </>
  );
}

function formatStoreAddress(store: StorePublic) {
  const parts = [store.address_street && `${store.address_street}${store.address_number ? `, ${store.address_number}` : ""}`, store.address_neighborhood, store.address_city].filter(Boolean);
  return parts.join(" · ") || store.address || "Confira a unidade no checkout";
}

function buildGroupKey(item: CartItem) {
  return JSON.stringify({
    mode: item.mode,
    sizeId: item.sizeId || "",
    sizeLabel: item.sizeLabel || "",
    price: item.price ?? 0,
    acaiTypeId: item.acaiTypeId || "",
    acaiTypeLabel: item.acaiTypeLabel || "",
    sorveteLabels: [...(item.sorveteLabels || [])].sort(),
    extrasLabels: [...(item.extrasLabels || [])].sort(),
    milkshakeFlavorLabel: item.milkshakeFlavorLabel || "",
    paidExtrasCount: item.paidExtrasCount || 0,
    paidExtrasUnitPrice: item.paidExtrasUnitPrice || 0,
    customValueCents: item.customValueCents || 0,
    customKind: item.customKind || "",
    commercialConfigId: item.commercialConfigId || "",
  });
}

function groupLabel(item: CartItem) {
  if (item.mode === "milkshake") return item.milkshakeFlavorLabel || "Produto";
  if (item.mode === "acai") return "Açaí";
  if (item.mode === "sorvete") return "Sorvete";
  if (item.mode === "mix") return "Açaí + Sorvete";
  if (item.mode === "custom") {
    if (item.customKind === "mix") return "Açaí + sorvete personalizado";
    return item.customKind === "sorvete" ? "Sorvete personalizado" : "Açaí personalizado";
  }
  return "Produto";
}

function renderItemDetails(it: CartItem) {
  const extrasPaid = itemExtrasPaidValue(it);

  if (it.mode === "custom") {
    return (
      <>
        <div><b>Valor escolhido:</b> {money((it.customValueCents ?? 0) / 100)}</div>
        {it.estimatedWeightGrams ? <div><b>Peso aproximado:</b> {it.estimatedWeightGrams} g</div> : null}
        {it.acaiTypeLabel ? <div><b>Açaí:</b> {it.acaiTypeLabel}</div> : null}
        {it.sorveteLabels?.length ? <div><b>Sorvetes:</b> {displayLabels(it.sorveteLabels) || "-"}</div> : null}
        <div><b>Adicionais:</b> {displayLabels(it.extrasLabels) || "-"}</div>
        {extrasPaid ? <div><b>Extras pagos:</b> {money(extrasPaid)}</div> : null}
      </>
    );
  }

  if (it.mode === "milkshake") {
    return (
      <>
        <div><b>Produto:</b> {it.milkshakeFlavorLabel || "-"}</div>
        {it.sizeLabel ? <div><b>Tamanho:</b> {it.sizeLabel}</div> : null}
      </>
    );
  }

  return (
    <>
      {it.sizeLabel ? <div><b>Tamanho:</b> {it.sizeLabel}</div> : null}
      {(it.mode === "acai" || it.mode === "mix") ? (
        <div><b>Açaí:</b> {it.acaiTypeLabel || "-"}</div>
      ) : null}
      {(it.mode === "sorvete" || it.mode === "mix") ? (
        <div><b>Sorvetes:</b> {displayLabels(it.sorveteLabels) || "-"}</div>
      ) : null}
      <div><b>Adicionais:</b> {displayLabels(it.extrasLabels) || "-"}</div>
      {extrasPaid ? <div><b>Extras pagos:</b> {money(extrasPaid)}</div> : null}
    </>
  );
}

function fulfillmentButton(active: boolean): React.CSSProperties {
  return active
    ? {
        ...ui.buttonPrimary,
        padding: 10,
      }
    : {
        ...ui.buttonSecondary,
        padding: 10,
      };
}

const qtyBtn: React.CSSProperties = {
  width: 30,
  height: 30,
  borderRadius: 999,
  border: "1px solid rgba(255,255,255,0.2)",
  background: "rgba(255,255,255,0.05)",
  color: "var(--text)",
  fontWeight: 800,
  fontSize: 18,
  cursor: "pointer",
};
