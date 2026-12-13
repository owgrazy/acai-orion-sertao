import Link from "next/link";
import { requireAdmin } from "@/lib/auth/require-admin";
import { ui } from "@/lib/ui";

export default async function AdminHome() {
  const { supabase } = await requireAdmin();
  const { data: stores } = await supabase.from("stores").select("slug,name,is_active,public_ordering_enabled").order("name");
  return <main style={ui.appBg}><section style={ui.page}>
    <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
      <h1 style={ui.title}>Painel administrativo</h1><Link href="/" style={{ color: "var(--primary)" }}>Voltar</Link>
    </header>
    <p style={ui.subtitle}>Escolha a unidade que deseja administrar.</p>
    <p><Link href="/admin/memberships" style={{ color: "var(--primary)" }}>Gerenciar acessos por unidade</Link></p>
    <p><Link href="/admin/clone" style={{ color: "var(--primary)" }}>Clonar catálogo entre unidades</Link></p>
    <p><Link href="/admin/stores/new" style={{ color: "var(--primary)" }}>Criar nova unidade</Link></p>
    <div style={{ display: "grid", gap: 14, marginTop: 18 }}>
      {(stores ?? []).map((store) => <Link key={store.slug} href={`/admin/${store.slug}`} style={{ ...ui.card, textDecoration: "none" }}>
        <div style={{ color: "var(--text)", fontWeight: 900, fontSize: 18 }}>{store.name}</div>
        <div style={{ color: "var(--text-secondary)", marginTop: 6 }}>{store.is_active && store.public_ordering_enabled !== false ? "Unidade ativa" : "Indisponível para pedidos"}</div>
      </Link>)}
    </div>
  </section></main>;
}
