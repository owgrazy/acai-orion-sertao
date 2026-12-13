"use client";

import { useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import AppHeader from "@/components/AppHeader";
import { supabase } from "@/lib/supabaseClient";
import { ui } from "@/lib/ui";
import { storePath } from "@/lib/store-client";

type Progress = { id: string; store_slug: string; order_code: string | null; created_at: string; fulfillment: "delivery" | "pickup"; status: string; status_updated_at: string };
const labels: Record<string, string> = { novo: "Pedido recebido", confirmado: "Confirmado", preparando: "Preparando", pronto: "Pronto", saiu_para_entrega: "Saiu para entrega", entregue: "Entregue", encerrado_automaticamente: "Encerrado por inatividade", cancelado: "Cancelado" };
const stages = ["novo", "confirmado", "preparando", "pronto", "saiu_para_entrega", "entregue"];

export default function PublicTrackingTokenPage() {
  const { token } = useParams<{ token: string }>();
  const router = useRouter();
  const [order, setOrder] = useState<Progress | null>(null);
  const [storeName, setStoreName] = useState("");
  const [error, setError] = useState(token ? "" : "Link inválido.");
  const [loading, setLoading] = useState(Boolean(token));

  useEffect(() => {
    if (!token) return;
    let cancelled = false;
    const load = async () => {
      const { data, error: rpcError } = await supabase.rpc("get_order_by_public_token", { p_token: token });
      if (cancelled) return;
      const value = (Array.isArray(data) ? data[0] : data) as Progress | undefined;
      setLoading(false);
      if (rpcError || !value) { setError("Pedido não encontrado ou código inválido."); return; }
      setError("");
      setOrder(value);
      const { data: profile } = await supabase.rpc("get_store_profile_public", { p_slug: value.store_slug });
      if (cancelled) return;
      const publicProfile = (Array.isArray(profile) ? profile[0] : profile) as { name?: string } | null;
      setStoreName(publicProfile?.name || value.store_slug);
    };
    void load();
    const timer = window.setInterval(() => void load(), 15000);
    return () => { cancelled = true; window.clearInterval(timer); };
  }, [token]);

  const menuHref = order ? storePath(order.store_slug, "/menu") : "/";
  return <><AppHeader contextStoreSlug={order?.store_slug} contextStoreName={order ? storeName : undefined} contextResolved={Boolean(order)} /><main style={ui.appBg}><section style={ui.pageNarrow}>
    <header style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center" }}><h1 style={ui.title}>Acompanhar pedido</h1><button style={ui.buttonSecondary} onClick={() => router.push(menuHref)}>{order ? "Menu" : "Escolher unidade"}</button></header>
    {loading ? <section style={ui.section}>Carregando…</section> : null}
    {error ? <section style={ui.section}><p style={{ margin: 0, color: "var(--danger)" }}>{error}</p></section> : null}
    {order ? <><section style={ui.section}><div style={{ fontSize: 13, color: "var(--text-secondary)" }}>Pedido</div><div style={{ fontSize: 26, fontWeight: 900, marginTop: 4 }}>{order.order_code || order.id}</div><div style={{ marginTop: 12, fontWeight: 800 }}>{labels[order.status] || order.status}</div><div style={{ color: "var(--text-secondary)", marginTop: 8, fontSize: 13 }}>Atualizado em {new Intl.DateTimeFormat("pt-BR", { dateStyle: "short", timeStyle: "short" }).format(new Date(order.status_updated_at))}</div></section><section style={ui.section}><b>Andamento</b>{order.status === "cancelado" ? <p>Pedido cancelado.</p> : order.status === "encerrado_automaticamente" ? <p>Este pedido foi encerrado automaticamente por falta de movimentação. Isso não confirma a entrega.</p> : <div style={{ display: "grid", gap: 10, marginTop: 12 }}>{stages.map((stage) => { const done = stages.indexOf(order.status) >= stages.indexOf(stage); return <div key={stage} style={{ display: "flex", gap: 10, alignItems: "center", padding: "10px 12px", borderRadius: 14, border: done ? "1px solid rgba(34,197,94,.35)" : "1px solid var(--border)", background: done ? "rgba(34,197,94,.12)" : "var(--surface)" }}><span>{done ? "✓" : "•"}</span><span>{stage === "saiu_para_entrega" && order.fulfillment === "pickup" ? "Pronto para retirada" : labels[stage]}</span></div>; })}</div>}</section></> : null}
  </section></main></>;
}
