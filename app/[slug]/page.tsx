import Link from "next/link";
import AppHeader from "@/components/AppHeader";
import { getStoreBySlug } from "@/lib/store-context";
import { notFound } from "next/navigation";
import { ui } from "@/lib/ui";

export default async function StoreHome({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const store = await getStoreBySlug(slug);
  if (!store || !store.is_active) notFound();
  const enabled = store.public_ordering_enabled !== false;
  return <><AppHeader /><main style={ui.appBg}><section style={ui.page}>
    <div style={ui.sectionSoft}><h1 style={ui.title}>{store.name}</h1>
      <p style={ui.subtitle}>{enabled ? "Faça seu pedido online." : "Esta unidade ainda não está disponível para pedidos."}</p>
      {enabled ? <Link href={`/${store.slug}/menu`} style={{ ...ui.buttonPrimary, textDecoration: "none" }}>Ver cardápio</Link> : null}
    </div>
  </section></main></>;
}
