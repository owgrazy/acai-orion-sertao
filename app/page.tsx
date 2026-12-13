"use client";
/* eslint-disable @next/next/no-img-element */

import Link from "next/link";
import { useEffect, useState } from "react";
import AppHeader from "@/components/AppHeader";
import OrionHero from "@/components/OrionHero";
import { isSupabaseConfigured, supabase } from "@/lib/supabaseClient";

type Store = {
  slug: string;
  name: string;
  is_active: boolean;
  public_ordering_enabled?: boolean;
  open_time?: string | null;
  close_time?: string | null;
  cover_image_url?: string | null;
  is_open?: boolean;
  whatsapp?: string | null;
  short_description?: string | null;
  catalog?: Featured[];
  catalogTypes?: string[];
};
type Featured = { name: string; image_url: string | null; type: string };

const categoryLabels = new Map([
  ["size", "Açaís"], ["acai_type", "Açaís"], ["sorvete_flavor", "Sorvetes"],
  ["milkshake", "Milkshakes"], ["bebida", "Bebidas"], ["combo", "Combos"],
]);

export default function HomePage() {
  const [stores, setStores] = useState<Store[]>([]);
  const [categories, setCategories] = useState(["Açaís", "Sorvetes", "Milkshakes"]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [isLogged, setIsLogged] = useState(false);
  const [preferred, setPreferred] = useState<{ name: string; slug: string } | null>(null);
  const [greeting, setGreeting] = useState("");
  const [preferredUnavailable, setPreferredUnavailable] = useState(false);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    let cancelled = false;
    const loadAccount = async () => {
      const { data: authData } = await supabase.auth.getUser();
      if (cancelled) return;
      setIsLogged(Boolean(authData.user));
      if (!authData.user) {
        setGreeting("");
        setPreferred(null);
        setPreferredUnavailable(false);
        return;
      }
      const { data: profile } = await supabase.from("profiles").select("full_name,preferred_store_id").eq("id", authData.user.id).maybeSingle();
      if (cancelled) return;
      setGreeting((profile?.full_name || (authData.user.user_metadata?.full_name as string) || "Cliente").split(" ")[0]);
      setPreferredUnavailable(false);
      if (!profile?.preferred_store_id) {
        setPreferred(null);
        return;
      }
      const { data: store } = await supabase.from("stores").select("name,slug,is_active").eq("id", profile.preferred_store_id).maybeSingle();
      if (cancelled) return;
      if (store?.is_active) {
        setPreferred(store as { name: string; slug: string });
      } else {
        setPreferred(null);
        setPreferredUnavailable(true);
      }
    };
    const timer = window.setTimeout(() => void loadAccount(), 0);
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      window.setTimeout(() => void loadAccount(), 0);
    });
    return () => { cancelled = true; window.clearTimeout(timer); subscription.unsubscribe(); };
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => {
      void (async () => {
        if (!isSupabaseConfigured) { setError("Ambiente local sem Supabase configurado."); setLoading(false); return; }
        const { data, error: queryError } = await supabase.from("stores").select("slug,name,is_active,public_ordering_enabled,cover_image_url").eq("is_active", true).order("name");
        if (queryError) { setError("Não foi possível carregar as unidades agora."); setLoading(false); return; }
        const nextStores = (data ?? []) as Store[];
        const enrichedStores: Store[] = await Promise.all(nextStores.map(async (store): Promise<Store> => {
          const [{ data: catalog }, { data: profile }] = await Promise.all([
            supabase.rpc("get_store_catalog", { p_slug: store.slug }),
            supabase.rpc("get_store_profile_public", { p_slug: store.slug }),
          ]);
          const publicProfile = (Array.isArray(profile) ? profile[0] : profile) as Partial<Store> | null;
          const fullCatalog = (catalog ?? []) as Featured[];
          const catalogItems: Featured[] = fullCatalog.filter((item: Featured) => item.image_url).slice(0, 3);
          return {
            ...store,
            ...publicProfile,
            is_open: Boolean(publicProfile?.is_open),
            catalog: catalogItems,
            // Featured cards are intentionally limited, but the category
            // navigation must reflect the complete public catalog.
            catalogTypes: fullCatalog.map((item) => item.type),
          };
        }));
        setStores(enrichedStores);
        const available = Array.from(new Set(enrichedStores.filter((store) => store.public_ordering_enabled !== false).flatMap((store) =>
          (store.catalogTypes ?? []).map((type) => categoryLabels.get(type)).filter(Boolean) as string[],
        )));
        if (available.length) setCategories(available);
        setLoading(false);
      })();
    }, 0);
    return () => window.clearTimeout(timer);
  }, []);

  return <div className="app-shell"><AppHeader /><main>
    <OrionHero
      description="Seu momento favorito do dia começa aqui. Escolha a unidade, monte sua delícia e deixe o resto com a gente."
      primaryHref="#unidades"
      primaryLabel="Quero fazer meu pedido"
      secondaryHref={isLogged ? "/account" : "/login"}
      secondaryLabel={isLogged ? "Minha conta" : "Entrar / Criar conta"}
      statusLabel={stores.some((store) => store.is_open) ? "Pedidos disponíveis" : "Unidades fechadas no momento"}
      metaLabel={stores.length ? `${stores.length} unidades para escolher` : "Catálogo local"}
      note="Texturas, frutas, cremes e combinações calculadas com carinho para cada unidade."
    />
    {greeting ? <section className="page-container home-account-prompt"><div className="surface" style={{ padding: 20, display: "grid", gap: 8 }}><span className="eyebrow">Sua conta</span><strong>Olá, {greeting}!</strong>{preferred ? <><span className="muted">Sua unidade preferida: {preferred.name}</span><div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}><Link className="btn btn--primary" href={`/${preferred.slug}`}>Pedir no {preferred.name}</Link><Link className="btn btn--secondary" href="#unidades">Escolher outra unidade</Link></div></> : <span className="muted">{preferredUnavailable ? "Sua unidade preferida está indisponível no momento. Escolha outra unidade." : "Escolha uma unidade para começar seu pedido."}</span>}</div></section> : null}
    <section id="como-pedir" className="page-container home-steps"><span className="eyebrow">Como pedir</span><h2>Escolha seu momento favorito.</h2><div className="steps-grid">{categories.slice(0, 3).map((category, index) => <Step key={category} number={`0${index + 1}`} icon={index === 0 ? "◒" : index === 1 ? "✦" : "◉"} title={category} text={index === 0 ? "Tamanhos protagonistas, bases cremosas e adicionais para criar o seu." : index === 1 ? "Sabores especiais para combinar, compartilhar ou guardar só para você." : "Cremosos, gelados e prontos para transformar qualquer pausa."} />)}</div></section>
    <section id="unidades" className="page-container" style={{ paddingTop: 0, scrollMarginTop: "calc(var(--header-height) + 18px)" }}>
      <div className="surface" style={{ padding: 24, display: "grid", gap: 18 }}>
        <div><span className="eyebrow">Escolha a unidade</span><h2 style={{ margin: "8px 0 0", fontFamily: "var(--font-display)", fontSize: "clamp(2rem,4vw,3rem)" }}>Onde você quer pedir?</h2><p className="muted" style={{ marginBottom: 0 }}>Catálogo, horários e entrega mudam de acordo com a unidade.</p></div>
        {loading ? <p className="muted">Carregando unidades...</p> : error ? <p className="muted">{error}</p> : stores.length ? <div className="store-card-grid">{stores.map((store) => { const available = store.public_ordering_enabled !== false && store.is_open === true; return <Link key={store.slug} className="store-card" href={`/${store.slug}`}><div className="store-card__art">{store.cover_image_url ? <img src={store.cover_image_url} alt="" /> : <span aria-hidden="true">🍧</span>}</div><div className="store-card__body"><div><span className="eyebrow">Unidade</span><h3>{store.name}</h3></div><span className={`store-card__status ${available ? "is-open" : "is-closed"}`}>{store.public_ordering_enabled === false ? "Pedidos em breve" : available ? "Pedidos disponíveis" : "Fechada agora"}</span>{store.open_time && store.close_time ? <span className="muted">Hoje, {store.open_time}–{store.close_time}</span> : null}<span className="store-card__link">Ver cardápio →</span></div></Link>; })}</div> : <p className="muted">Nenhuma unidade disponível no momento.</p>}
      </div>
    </section>
  </main></div>;
}


function Step({ number, icon, title, text }: { number: string; icon: string; title: string; text: string }) { return <article className="surface step-card"><span>{number}</span><div className="step-icon" aria-hidden="true">{icon}</div><h3>{title}</h3><p>{text}</p></article>; }
