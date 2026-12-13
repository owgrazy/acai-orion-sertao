/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import AppHeader from "@/components/AppHeader";
import OrionHero from "@/components/OrionHero";
import { createClient } from "@/lib/supabase/server";
import { getStoreBySlug } from "@/lib/store-context";
import { storePath } from "@/lib/store-client";
import { notFound } from "next/navigation";

type CatalogItem = { type: string; category: string | null; name: string; price: number | null; image_url: string | null };
type StoreSettings = { open_time: string | null; close_time: string | null; force_closed?: boolean | null; is_open?: boolean | null; status_message?: string | null };

export default async function StoreHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = await getStoreBySlug(slug);
  if (!store || !store.is_active) notFound();
  const supabase = await createClient();
  const [{ data: authData }, { data: catalog }, { data: settings }] = await Promise.all([
    supabase.auth.getUser(),
    supabase.rpc("get_store_catalog", { p_slug: slug }),
    supabase.rpc("get_store_profile_public", { p_slug: slug }).maybeSingle(),
  ]);
  const isLogged = Boolean(authData.user);
  const items = (catalog ?? []) as CatalogItem[];
  const grouped = new Map<string, CatalogItem>();
  for (const item of items) {
    const category = item.category || (item.type === "size" ? "Açaís" : item.type === "sorvete_flavor" ? "Sorvetes" : item.type === "milkshake" ? "Milkshakes" : item.type);
    if (!grouped.has(category)) grouped.set(category, item);
  }
  const categories = Array.from(grouped.entries()).slice(0, 6);
  const publicSettings = settings as StoreSettings | null;
  const enabled = store.public_ordering_enabled !== false && publicSettings?.is_open === true;
  const hours = publicSettings?.open_time && publicSettings.close_time ? `${publicSettings.open_time}–${publicSettings.close_time}` : "Consulte a unidade";
  const extraCount = items.filter((item) => item.type === "extra").length;
  const metaLabel = extraCount >= 50 ? "Mais de 50 adicionais" : `${extraCount} adicionais disponíveis`;

  return (
    <div className="app-shell">
      <AppHeader />
      <main>
        <OrionHero
          description={publicSettings?.status_message || (enabled ? "Seu momento favorito do dia começa aqui. Monte sua delícia e receba onde estiver." : "Esta unidade está se preparando para receber pedidos online.")}
          primaryHref={`/${store.slug}/menu`}
          primaryLabel="Monte sua delícia"
          secondaryHref={isLogged ? storePath(store.slug, "/account") : storePath(store.slug, "/login")}
          secondaryLabel={isLogged ? "Minha conta" : "Entrar / Criar conta"}
          statusLabel={enabled ? "Pedidos abertos" : "Em breve"}
          metaLabel={metaLabel}
          note={store.short_description || (store.whatsapp ? `Pedidos pelo WhatsApp ${formatPhone(store.whatsapp)}.` : `Feito na hora para a unidade ${store.name}.`)}
          details={`${hours} · ${formatAddress(store)}`}
        />
        {!isLogged ? <section className="page-container unit-account-prompt" style={{ paddingTop: 0 }}>
          <div className="surface" style={{ padding: 20, display: "grid", gap: 8 }}>
            <span className="eyebrow">Mais praticidade nos seus próximos pedidos</span>
            <h2 style={{ margin: 0, fontFamily: "var(--font-display)" }}>Você não precisa criar uma conta para pedir.</h2>
            <p className="muted" style={{ margin: 0 }}>Crie sua conta gratuitamente e tenha seus dados, endereços, unidade preferida e histórico de pedidos sempre à mão.</p>
            <div style={{ display: "flex", gap: 10, flexWrap: "wrap", marginTop: 6 }}>
              <Link className="btn btn--secondary" href={`/${store.slug}/login`}>Criar minha conta</Link>
              <Link className="btn btn--primary" href={`/${store.slug}/menu`}>Quero fazer meu pedido</Link>
            </div>
          </div>
        </section> : null}
        <section className="page-container" style={{ paddingTop: 0 }}>
          <div>
            <span className="eyebrow">O que vai adoçar seu dia?</span>
            <h2 style={{ margin: "8px 0 20px", fontFamily: "var(--font-display)", fontSize: "clamp(2rem,4vw,3rem)" }}>Uma vitrine feita para você.</h2>
            <div className="store-card-grid">
              {categories.length ? categories.map(([category, item]) => (
                <Link className="store-card store-category-card" key={category} href={`/${store.slug}/menu`}>
                  <div className="store-card__art">
                    {store.cover_image_url && category === categories[0]?.[0] ? <img src={store.cover_image_url} alt="" /> : item.image_url ? <img src={item.image_url} alt="" /> : <span aria-hidden="true">✦</span>}
                  </div>
                  <div className="store-card__body">
                    <span className="eyebrow">No cardápio</span>
                    <h3>{category}</h3>
                    <span className="muted">Opções disponíveis nesta unidade.</span>
                    <span className="store-card__link">Explorar →</span>
                  </div>
                </Link>
              )) : <div className="surface" style={{ padding: 20 }}>Cardápio em preparação.</div>}
            </div>
          </div>
        </section>
        <section className="page-container" style={{ paddingTop: 0 }}>
          <div className="surface" style={{ padding: 24 }}>
            <span className="eyebrow">Da nossa galáxia para você</span>
            <h2 style={{ margin: "8px 0 20px", fontFamily: "var(--font-display)", fontSize: "clamp(2rem,4vw,3rem)" }}>Do pedido ao acompanhamento.</h2>
            <div className="steps-grid"><Step number="01" title="Escolha" text="Tamanhos, sabores, milkshakes e combinações para o seu momento." /><Step number="02" title="Personalize" text="Adicionais inclusos, extras pagos e modalidades configuradas pela unidade." /><Step number="03" title="Receba" text="Entrega ou retirada, com acompanhamento simples e transparente." /></div>
          </div>
        </section>
        <section className="page-container" style={{ paddingTop: 0 }}>
          <div className="surface" style={{ padding: 24, display: "grid", gap: 8 }}>
            <span className="eyebrow">Informações da unidade</span>
            <h2 style={{ margin: 0, fontFamily: "var(--font-display)" }}>{store.name}</h2>
            <p className="muted" style={{ margin: 0 }}>{formatAddress(store)}</p>
            <p className="muted" style={{ margin: 0 }}>Horário: {hours} · {store.whatsapp ? `WhatsApp: ${formatPhone(store.whatsapp)}` : "Delivery e retirada conforme disponibilidade"}</p>
            {store.maps_url ? <a className="btn btn--secondary" href={store.maps_url} target="_blank" rel="noreferrer" style={{ width: "fit-content" }}>Abrir localização</a> : null}
            <Link className="btn btn--primary" href={`/${store.slug}/menu`} style={{ marginTop: 10, width: "fit-content" }}>Abrir cardápio</Link>
          </div>
        </section>
      </main>
    </div>
  );
}

function formatAddress(store: { address?: string | null; address_street?: string | null; address_number?: string | null; address_neighborhood?: string | null; address_city?: string | null; address_complement?: string | null; address_reference?: string | null }) {
  const parts = [store.address_street && `${store.address_street}${store.address_number ? `, ${store.address_number}` : ""}`, store.address_neighborhood, store.address_city, store.address_complement, store.address_reference && `Referência: ${store.address_reference}`].filter(Boolean);
  return parts.join(" · ") || store.address || "Endereço disponível no checkout";
}

function formatPhone(value: string) {
  const all = value.replace(/\D/g, "");
  const hasCountry = all.startsWith("55") && all.length > 11;
  const digits = (hasCountry ? all.slice(2) : all).slice(0, 11);
  if (digits.length <= 2) return hasCountry ? `+55 ${digits}` : digits;
  if (digits.length <= 7) return `${hasCountry ? "+55 " : ""}(${digits.slice(0, 2)}) ${digits.slice(2)}`;
  return `${hasCountry ? "+55 " : ""}(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`;
}

function Step({ number, title, text }: { number: string; title: string; text: string }) {
  return <article className="step-card"><span>{number}</span><div className="step-icon" aria-hidden="true">✦</div><h3>{title}</h3><p>{text}</p></article>;
}
