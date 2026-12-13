import Link from "next/link";
import { requireStoreAdmin } from "@/lib/auth/require-admin";
import { ui } from "@/lib/ui";

export default async function StoreAdminHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; const { supabase } = await requireStoreAdmin(slug);
  const { data: store } = await supabase.from("stores").select("id,name,timezone,is_active,public_ordering_enabled").eq("slug", slug).maybeSingle();
  const storeId = store?.id ?? "";
  const [{ data: settings }, { count: productCount }, { data: orders }] = await Promise.all([
    supabase.from("store_settings").select("open_time,close_time,force_closed").eq("store_id", storeId).maybeSingle(),
    supabase.from("products").select("id", { count: "exact", head: true }).eq("store_id", storeId).eq("is_available", true),
    supabase.from("orders").select("status,total_final,created_at").eq("store_id", storeId).gte("created_at", new Date(new Date().setHours(0, 0, 0, 0)).toISOString()),
  ]);
  const todayOrders = orders ?? [];
    const pending = todayOrders.filter((order) => order.status === "novo").length;
    const inProgress = todayOrders.filter((order) => ["confirmado", "preparando", "pronto", "saiu_para_entrega"].includes(order.status)).length;
    const completed = todayOrders.filter((order) => ["entregue", "encerrado_automaticamente", "cancelado"].includes(order.status)).length;
  const total = todayOrders.reduce((sum, order) => sum + Number(order.total_final ?? 0), 0);
  const money = total.toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
  const links = [["orders", "Pedidos"], ["products", "Produtos"], ["delivery-areas", "Áreas de delivery"], ["store", "Horários e loja"], ["commercial", "Configurações comerciais"]];
  const statusText = store?.is_active && store.public_ordering_enabled !== false && !settings?.force_closed ? "Aberta para pedidos" : "Indisponível para pedidos";
  return <main style={ui.appBg}><section style={ui.page}><header style={{ display: "flex", justifyContent: "space-between", alignItems: "flex-start", gap: 16, flexWrap: "wrap" }}><div><p className="eyebrow">Unidade {slug}</p><h1 style={ui.title}>{store?.name ?? slug}</h1><p style={ui.subtitle}>Visão geral da operação de hoje.</p></div><Link href={`/admin/${slug}/store`} className="btn btn--secondary">Ajustar horários</Link></header>
    <section className="admin-overview-status" aria-label="Situação da unidade"><strong>{statusText}</strong><span>{settings?.open_time && settings?.close_time ? `${settings.open_time}–${settings.close_time}` : "Horário não configurado"}</span></section>
    <div className="admin-metric-grid" aria-label="Indicadores de hoje"><Link href={`/admin/${slug}/orders`} className="admin-metric-card"><span>Pedidos hoje</span><strong>{todayOrders.length}</strong><small>{money}</small></Link><Link href={`/admin/${slug}/orders?status=pending`} className="admin-metric-card"><span>Aguardando atendimento</span><strong>{pending}</strong><small>Novos pedidos</small></Link><Link href={`/admin/${slug}/orders?status=preparing`} className="admin-metric-card"><span>Em andamento</span><strong>{inProgress}</strong><small>Preparação ou entrega</small></Link><Link href={`/admin/${slug}/orders`} className="admin-metric-card"><span>Concluídos ou encerrados</span><strong>{completed}</strong><small>Inclui cancelados</small></Link></div>
    <section className="admin-card" style={{ marginTop: 18 }}><div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}><div><h2 style={{ margin: 0 }}>Acessos rápidos</h2><p className="field-hint">{productCount ?? 0} produtos disponíveis no catálogo.</p></div><Link href={`/admin/${slug}/products`} className="btn btn--primary">Gerenciar produtos</Link></div><div className="admin-quick-links">{links.map(([path, label]) => <Link key={path} href={`/admin/${slug}/${path}`} className="btn btn--secondary">{label}</Link>)}</div></section>
  </section></main>;
}
