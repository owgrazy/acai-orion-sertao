"use client";

import Image from "next/image";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import { isSupabaseConfigured, supabase } from "@/lib/supabaseClient";
import { getStoreSlugFromPathname, hasExplicitStoreContext, storePath } from "@/lib/store-client";
import ThemeToggle from "@/components/ThemeToggle";

type ProfileData = { full_name: string | null; role: string | null };
type AppHeaderProps = { contextStoreSlug?: string; contextStoreName?: string; contextResolved?: boolean };

export default function AppHeader({ contextStoreSlug, contextStoreName, contextResolved }: AppHeaderProps = {}) {
  const pathname = usePathname();
  const router = useRouter();
  const routeStoreSlug = getStoreSlugFromPathname(pathname);
  const routeHasUnitContext = hasExplicitStoreContext(pathname);
  const hasUnitContext = contextResolved === true ? Boolean(contextStoreSlug) : routeHasUnitContext;
  const storeSlug = contextStoreSlug || routeStoreSlug;
  const storeLabel = contextStoreName || storeSlug;
  const [menuOpen, setMenuOpen] = useState(false);
  const [loading, setLoading] = useState(isSupabaseConfigured);
  const [isLogged, setIsLogged] = useState(false);
  const [userName, setUserName] = useState("");
  const [role, setRole] = useState<string | null>(null);
  const loadingUserRef = useRef(false);
  const drawerRef = useRef<HTMLElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const loadUser = useCallback(async () => {
    if (loadingUserRef.current) return;
    loadingUserRef.current = true;
    try {
    if (!isSupabaseConfigured) { setLoading(false); return; }
    const { data } = await supabase.auth.getUser();
    const user = data?.user;
    if (!user) { setIsLogged(false); setUserName(""); setRole(null); setLoading(false); return; }
    const { data: profile } = await supabase.from("profiles").select("full_name, role").eq("id", user.id).maybeSingle();
    const p = profile as ProfileData | null;
    const displayName = p?.full_name || (user.user_metadata?.full_name as string) || (user.user_metadata?.name as string) || "Cliente";
    setIsLogged(true); setUserName(displayName.trim().split(/\s+/)[0] || "Cliente"); setRole(p?.role || null); setLoading(false);
    } finally {
      loadingUserRef.current = false;
    }
  }, []);

  useEffect(() => {
    if (!isSupabaseConfigured) return;
    const timer = window.setTimeout(() => void loadUser(), 0);
    const { data: { subscription } } = supabase.auth.onAuthStateChange(() => {
      // Supabase holds an internal auth lock while notifying listeners. Defer
      // all follow-up Supabase calls until that lock has been released.
      window.setTimeout(() => void loadUser(), 0);
    });
    return () => { window.clearTimeout(timer); subscription.unsubscribe(); };
  }, [loadUser]);
  useEffect(() => { if (!menuOpen) return; document.body.classList.add("drawer-open"); const previous = document.activeElement as HTMLElement | null; const trigger = triggerRef.current; drawerRef.current?.querySelector<HTMLElement>("a,button")?.focus(); const onKey = (event: KeyboardEvent) => { if (event.key === "Escape") setMenuOpen(false); }; document.addEventListener("keydown", onKey); return () => { document.body.classList.remove("drawer-open"); document.removeEventListener("keydown", onKey); (previous ?? trigger)?.focus(); }; }, [menuOpen]);
  async function logout() { await supabase.auth.signOut(); router.push(hasUnitContext ? storePath(storeSlug, "/menu") : "/"); }
  const menu = hasUnitContext ? storePath(storeSlug, "/menu") : "/";
  const cart = hasUnitContext ? storePath(storeSlug, "/cart") : "/";
  const login = hasUnitContext ? storePath(storeSlug, "/login") : "/login";
  const showUnit = hasUnitContext;
  return <><header className="app-header"><div className="app-header__inner"><Link className="brand" href="/" aria-label="Açaí Órion — início"><Image className="brand__logo" src="/logo-orion-white.png" alt="" width={42} height={42} priority /><span className="brand__text"><span className="brand__name">Açaí Órion</span>{showUnit ? <span className="brand__unit">{storeLabel}</span> : null}</span></Link><div className="header-actions">{!loading ? (isLogged ? <Link className="header-account" aria-label={`Minha conta de ${userName}`} href={hasUnitContext ? storePath(storeSlug, "/account") : "/account"}>Olá, {userName}</Link> : <Link className="header-account" href={login}>Entrar</Link>) : null}<ThemeToggle /><button ref={triggerRef} className="icon-button" onClick={() => setMenuOpen(true)} aria-label="Abrir menu" aria-expanded={menuOpen}>☰</button></div></div></header>{menuOpen ? <><button className="drawer-overlay" onClick={() => setMenuOpen(false)} aria-label="Fechar menu" tabIndex={-1} /><aside id="main-drawer" ref={drawerRef} className="drawer" role="dialog" aria-modal="true" aria-label="Navegação principal"><div className="drawer__header"><div><strong>Menu</strong><span className="muted" style={{ display: "block", fontSize: 13 }}>{isLogged ? `Olá, ${userName}` : "Peça do seu jeito"}</span></div><button className="icon-button" onClick={() => setMenuOpen(false)} aria-label="Fechar menu">×</button></div><nav className="drawer__nav" onClick={() => setMenuOpen(false)}><MenuLink href="/" icon="⌂">Início</MenuLink><MenuLink href={menu} icon="◫">{hasUnitContext ? "Cardápio" : "Escolher unidade"}</MenuLink><MenuLink href={cart} icon="◉">{hasUnitContext ? "Carrinho" : "Escolher unidade"}</MenuLink><MenuLink href="/" icon="⌖">Trocar unidade</MenuLink>{isLogged ? <><MenuLink href={hasUnitContext ? storePath(storeSlug, "/my-orders") : "/my-orders"} icon="◷">Meus pedidos</MenuLink><MenuLink href={hasUnitContext ? storePath(storeSlug, "/account") : "/account"} icon="○">Minha conta</MenuLink></> : null}{role === "admin" ? <><div className="drawer__divider" /><MenuLink href="/admin" icon="◇">Painel admin</MenuLink><MenuLink href={`/admin/${storeSlug}/orders`} icon="▤">Pedidos</MenuLink><MenuLink href={`/admin/${storeSlug}/products`} icon="□">Produtos</MenuLink><MenuLink href={`/admin/${storeSlug}/commercial`} icon="✦">Comercial</MenuLink></> : null}<div className="drawer__divider" />{!isLogged ? <MenuLink href={login} icon="→">Entrar / Cadastrar</MenuLink> : <button onClick={logout} className="drawer__link" style={{ border: 0, background: "transparent", cursor: "pointer", textAlign: "left" }}><span aria-hidden="true">↪</span>Sair</button>}</nav></aside></> : null}</>;
}

function MenuLink({ href, icon, children }: { href: string; icon: string; children: React.ReactNode }) { return <Link href={href} className="drawer__link"><span aria-hidden="true">{icon}</span><span>{children}</span></Link>; }
