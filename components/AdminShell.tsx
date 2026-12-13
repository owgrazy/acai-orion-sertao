"use client";

import Image from "next/image";
import Link from "next/link";
import { useEffect, useState } from "react";
import { usePathname, useRouter } from "next/navigation";
import ThemeToggle from "@/components/ThemeToggle";
import { getStoreSlugFromPathname, storePath } from "@/lib/store-client";
import { listAuthorizedStoresAction } from "@/app/admin/actions";

const links = [
  ["", "Visão geral", "◇"],
  ["orders", "Pedidos", "▤"],
  ["products", "Produtos", "□"],
  ["delivery-areas", "Áreas de delivery", "⌖"],
  ["store", "Horários e loja", "◴"],
  ["commercial", "Configuração comercial", "✦"],
] as const;

export default function AdminShell({ children, storeSlug }: { children: React.ReactNode; storeSlug?: string }) {
  const [open, setOpen] = useState(false);
  const [stores, setStores] = useState<Array<{ slug: string; name: string; is_active: boolean }>>([]);
  const pathname = usePathname();
  const router = useRouter();
  const pathSegments = (pathname || "").split("/").filter(Boolean);
  const pathnameStoreSlug = pathSegments[0] === "admin" && pathSegments[1] && !["orders", "products", "delivery-areas", "store", "commercial", "memberships", "clone", "stores"].includes(pathSegments[1].toLowerCase())
    ? getStoreSlugFromPathname(pathname)
    : undefined;
  const effectiveStoreSlug = storeSlug ?? pathnameStoreSlug;
  useEffect(() => { const timer = window.setTimeout(() => { void listAuthorizedStoresAction().then((result) => { if (result.ok) setStores(result.stores); }); }, 0); return () => window.clearTimeout(timer); }, []);
  useEffect(() => { if (!open) return; document.body.classList.add("drawer-open"); const close = (event: KeyboardEvent) => { if (event.key === "Escape") setOpen(false); }; document.addEventListener("keydown", close); return () => { document.body.classList.remove("drawer-open"); document.removeEventListener("keydown", close); }; }, [open]);
  const base = effectiveStoreSlug ? `/admin/${effectiveStoreSlug}` : "/admin";
  const siteMenu = effectiveStoreSlug ? storePath(effectiveStoreSlug, "/menu") : "/menu";
  function changeStore(nextSlug: string) {
    if (!nextSlug) return;
    const segments = (pathname || "/admin").split("/").filter(Boolean);
    const nextPath = segments[0] === "admin" && segments[1] && !["orders", "products", "delivery-areas", "store", "commercial", "memberships", "clone", "stores"].includes(segments[1].toLowerCase())
      ? ["admin", nextSlug, ...segments.slice(2)].join("/")
      : ["admin", nextSlug, ...(segments[0] === "admin" ? segments.slice(1) : [])].join("/");
    setOpen(false);
    router.push(`/${nextPath}`);
  }
  const unitSelector = stores.length > 0 ? <label className="admin-unit-selector">Unidade administrada<select aria-label="Unidade administrada" value={effectiveStoreSlug ?? ""} onChange={(event) => changeStore(event.target.value)}><option value="" disabled>Selecione uma unidade</option>{stores.map((store) => <option key={store.slug} value={store.slug}>{store.name}</option>)}</select></label> : null;
  const navigation = <nav style={{ display: "grid", gap: 5, marginTop: 22 }} aria-label="Administração">{unitSelector}{links.map(([suffix, label, icon]) => <Link key={suffix || "home"} className="admin-nav-link" href={`${base}${suffix ? `/${suffix}` : ""}`} onClick={() => setOpen(false)}><span aria-hidden="true" style={{ width: 24 }}>{icon}</span>{label}</Link>)}<div className="drawer__divider" /><Link className="admin-nav-link" href={siteMenu} onClick={() => setOpen(false)}><span aria-hidden="true" style={{ width: 24 }}>←</span>Voltar ao site</Link></nav>;
  const unitLabel = effectiveStoreSlug ? `Unidade ${effectiveStoreSlug}` : "Administração global";
  return <div className="admin-layout"><aside className="admin-sidebar"><Link className="brand" href={base}><Image className="brand__logo" src="/logo-orion-white.png" alt="" width={40} height={40} /><span><strong>Órion Admin</strong><small className="admin-unit-label">{unitLabel}</small></span></Link>{navigation}<div style={{ marginTop: "auto" }}><ThemeToggle /></div></aside><div className="admin-content"><header className="admin-mobile-nav"><Link className="brand" href={base}><Image className="brand__logo" src="/logo-orion-white.png" alt="" width={40} height={40} /><span><strong>Órion Admin</strong><small className="admin-unit-label">{unitLabel}</small></span></Link><div className="header-actions"><ThemeToggle /><button className="icon-button" onClick={() => setOpen(true)} aria-label="Abrir navegação administrativa">☰</button></div></header>{children}</div>{open ? <><button className="drawer-overlay" onClick={() => setOpen(false)} aria-label="Fechar navegação" /><aside className="drawer" role="dialog" aria-modal="true" aria-label="Navegação administrativa"><div className="drawer__header"><strong>{unitLabel}</strong><button className="icon-button" onClick={() => setOpen(false)} aria-label="Fechar navegação">×</button></div>{navigation}</aside></> : null}</div>;
}
