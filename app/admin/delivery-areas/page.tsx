"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import ToggleSwitch from "@/components/ui/ToggleSwitch";
import { ConfirmDialog } from "@/components/ui/Toast";
import { supabase } from "@/lib/supabaseClient";
import { ui } from "@/lib/ui";
import { getStoreSlugFromPathname } from "@/lib/store-client";
import { createDeliveryAreaAction, deleteDeliveryAreaAction, updateDeliveryAreaAction } from "../actions";

type DeliveryArea = { id: string; name: string; fee: number; is_active: boolean; sort_order: number };
function centsToBrl(value: number) { return Number(value || 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" }); }
function parseMoney(value: string) { const parsed = Number(value.replace(/[^0-9,.-]/g, "").replace(/\./g, "").replace(",", ".")); return Number.isFinite(parsed) && parsed >= 0 ? parsed : 0; }

export default function DeliveryAreasPage() {
  const storeSlug = getStoreSlugFromPathname(usePathname());
  const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [err, setErr] = useState(""); const [notice, setNotice] = useState("");
  const [areas, setAreas] = useState<DeliveryArea[]>([]); const [search, setSearch] = useState(""); const [showForm, setShowForm] = useState(false); const [editingId, setEditingId] = useState<string | null>(null);
  const [pendingDelete, setPendingDelete] = useState<DeliveryArea | null>(null);
  const [name, setName] = useState(""); const [fee, setFee] = useState(""); const [sortOrder, setSortOrder] = useState("0");
  const load = useCallback(async () => { setLoading(true); setErr(""); const { data: store } = await supabase.from("stores").select("id").eq("slug", storeSlug).single(); const { data, error } = await supabase.from("delivery_areas").select("id,name,fee,is_active,sort_order").eq("store_id", store?.id ?? "").order("sort_order").order("name"); setLoading(false); if (error) { setErr("Não foi possível carregar as áreas."); return; } setAreas((data ?? []).map((area: { id: string; name: string; fee: number | string; is_active: boolean; sort_order: number }) => ({ ...area, fee: Number(area.fee || 0) }))); }, [storeSlug]);
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);
  const filtered = useMemo(() => { const query = search.trim().toLowerCase(); return areas.filter((area) => !query || area.name.toLowerCase().includes(query)); }, [areas, search]);
  function resetForm() { setName(""); setFee(""); setSortOrder("0"); setEditingId(null); setShowForm(false); }
  function beginEdit(area: DeliveryArea) { setEditingId(area.id); setName(area.name); setFee(area.fee.toFixed(2).replace(".", ",")); setSortOrder(String(area.sort_order ?? 0)); setShowForm(true); }
  async function saveArea() { if (name.trim().length < 2) { setErr("Informe o bairro ou localidade."); return; } setSaving(true); setErr(""); setNotice(""); const payload = { name: name.trim(), fee: parseMoney(fee), sort_order: Math.round(Number(sortOrder) || 0), is_active: true }; const result = editingId ? await updateDeliveryAreaAction(editingId, payload, storeSlug) : await createDeliveryAreaAction(payload, storeSlug); setSaving(false); if (!result.ok) { setErr(result.error); return; } setNotice(editingId ? "Área atualizada." : "Área criada."); resetForm(); await load(); }
  async function toggle(area: DeliveryArea) { const result = await updateDeliveryAreaAction(area.id, { is_active: !area.is_active }, storeSlug); if (!result.ok) { setErr(result.error); return; } setNotice("Status atualizado."); await load(); }
  async function remove(area: DeliveryArea) { const result = await deleteDeliveryAreaAction(area.id, storeSlug); if (!result.ok) { setErr(result.error); return; } setNotice("Área excluída."); await load(); }
  return <><ConfirmDialog open={Boolean(pendingDelete)} title="Excluir área de entrega" message={pendingDelete ? `Excluir a área ${pendingDelete.name}?` : ""} confirmLabel="Excluir" destructive onConfirm={() => { if (pendingDelete) void remove(pendingDelete); setPendingDelete(null); }} onCancel={() => setPendingDelete(null)} /><main style={ui.appBg}><section style={ui.page}><header className="admin-page-header"><div><p className="eyebrow">Unidade {storeSlug}</p><h1 style={ui.title}>Áreas de entrega</h1><p style={ui.subtitle}>Defina bairros, taxas e disponibilidade sem alterar pedidos históricos.</p></div><button type="button" className="btn btn--primary" onClick={() => { setEditingId(null); setName(""); setFee(""); setSortOrder("0"); setShowForm((value) => !value); }}>{showForm ? "Fechar formulário" : "Nova área"}</button></header>
    {err ? <p className="feedback feedback--error" role="alert">{err}</p> : null}{notice ? <p className="feedback feedback--success" role="status">{notice}</p> : null}
    {showForm ? <section className="admin-card" aria-label="Formulário de área"><h2>{editingId ? "Editar área" : "Nova área"}</h2><div className="form-grid"><label className="field">Bairro ou localidade<input value={name} onChange={(event) => setName(event.target.value)} placeholder="Ex.: Centro" /></label><label className="field">Taxa de entrega (R$)<input inputMode="decimal" value={fee} onChange={(event) => setFee(event.target.value)} placeholder="0,00" /></label><label className="field">Ordem de exibição<input type="number" value={sortOrder} onChange={(event) => setSortOrder(event.target.value)} /></label></div><div className="form-actions"><button type="button" className="btn btn--primary" disabled={saving} onClick={() => void saveArea()}>{saving ? "Salvando…" : "Salvar área"}</button><button type="button" className="btn btn--ghost" onClick={resetForm}>Cancelar</button></div></section> : null}
    <section className="admin-card" style={{ marginTop: 16 }}><div className="admin-toolbar"><label className="field">Pesquisar áreas<input value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Digite um bairro" /></label><span className="field-hint">{filtered.length} de {areas.length} áreas</span></div>{loading ? <p className="field-hint">Carregando áreas…</p> : filtered.length === 0 ? <p className="empty-state">Nenhuma área encontrada.</p> : <div className="compact-list">{filtered.map((area) => <article className="compact-row" key={area.id}><div><strong>{area.name}</strong><span>{centsToBrl(area.fee)} · ordem {area.sort_order ?? 0}</span></div><div className="compact-row__actions"><ToggleSwitch checked={area.is_active} onChange={() => void toggle(area)} /><button type="button" className="btn btn--secondary" onClick={() => beginEdit(area)}>Editar</button><button type="button" className="btn btn--danger" onClick={() => setPendingDelete(area)}>Excluir</button></div></article>)}</div>}</section>
  </section></main></>;
}
