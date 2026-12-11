import Link from "next/link";
import AppHeader from "@/components/AppHeader";
import { requireStoreAdmin } from "@/lib/auth/require-admin";
import { ui } from "@/lib/ui";

export default async function StoreAdminHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params; await requireStoreAdmin(slug);
  const links = [["orders", "Pedidos"], ["products", "Produtos"], ["delivery-areas", "Áreas de delivery"], ["store", "Horários e loja"], ["commercial", "Configurações comerciais"]];
  return <><AppHeader /><main style={ui.appBg}><section style={ui.page}><h1 style={ui.title}>Administração: {slug}</h1><div style={{ display: "grid", gap: 12 }}>{links.map(([path, label]) => <Link key={path} href={`/admin/${slug}/${path}`} style={{ ...ui.card, textDecoration: "none", color: "#fff" }}>{label}</Link>)}</div></section></main></>;
}
