"use client";
/* eslint-disable @next/next/no-img-element */

import { useCallback, useEffect, useMemo, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { ui } from "@/lib/ui";
import { updateAutoCloseSettingsAction, updateStoreProfileAction, updateStoreScheduleAction } from "../actions";
import { getStoreSlugFromPathname } from "@/lib/store-client";
import { ConfirmDialog, Toast } from "@/components/ui/Toast";

type Profile = { id: string; name: string; short_description: string | null; cover_image_url: string | null; address_street: string | null; address_number: string | null; address_neighborhood: string | null; address_city: string | null; address_complement: string | null; address_reference: string | null; maps_url: string | null; whatsapp: string | null; timezone: string; open_time: string; close_time: string; force_closed: boolean };
type ScheduleDay = { weekday: number; is_enabled: boolean; open_time: string; close_time: string };
type ScheduleException = { exception_date: string; is_closed: boolean; open_time: string | null; close_time: string | null; reason: string | null };
const dayNames = ["Domingo", "Segunda-feira", "Terça-feira", "Quarta-feira", "Quinta-feira", "Sexta-feira", "Sábado"];
const defaultSchedule = (open = "18:00", close = "23:30"): ScheduleDay[] => Array.from({ length: 7 }, (_, weekday) => ({ weekday, is_enabled: true, open_time: open, close_time: close }));
const empty: Profile = { id: "", name: "", short_description: "", cover_image_url: null, address_street: "", address_number: "", address_neighborhood: "", address_city: "", address_complement: "", address_reference: "", maps_url: "", whatsapp: "", timezone: "America/Fortaleza", open_time: "18:00", close_time: "23:30", force_closed: false };
type Draft = Omit<Profile, "id" | "cover_image_url" | "timezone">;
const draftKey = (slug: string) => `orion_admin_store_draft_${slug}_v1`;
function editableDraft(profile: Profile): Draft {
  return {
    name: profile.name,
    short_description: profile.short_description,
    address_street: profile.address_street,
    address_number: profile.address_number,
    address_neighborhood: profile.address_neighborhood,
    address_city: profile.address_city,
    address_complement: profile.address_complement,
    address_reference: profile.address_reference,
    maps_url: profile.maps_url,
    whatsapp: profile.whatsapp,
    open_time: profile.open_time,
    close_time: profile.close_time,
    force_closed: profile.force_closed,
  };
}

export default function AdminStorePage() {
  const storeSlug = getStoreSlugFromPathname(usePathname());
  const [profile, setProfile] = useState<Profile>(empty); const [schedule, setSchedule] = useState<ScheduleDay[]>(defaultSchedule()); const [exceptions, setExceptions] = useState<ScheduleException[]>([]); const [exceptionDraft, setExceptionDraft] = useState<ScheduleException>({ exception_date: "", is_closed: true, open_time: "18:00", close_time: "23:30", reason: "" }); const [temporaryUntil, setTemporaryUntil] = useState(""); const [temporaryReason, setTemporaryReason] = useState(""); const [autoCloseEnabled, setAutoCloseEnabled] = useState(false); const [autoCloseHours, setAutoCloseHours] = useState(5); const [loading, setLoading] = useState(true); const [saving, setSaving] = useState(false); const [uploading, setUploading] = useState(false); const [message, setMessage] = useState(""); const [error, setError] = useState(""); const [coverError, setCoverError] = useState(""); const [removeOpen, setRemoveOpen] = useState(false); const [pendingFile, setPendingFile] = useState<File | null>(null); const [previewUrl, setPreviewUrl] = useState<string | null>(null); const [pendingRemove, setPendingRemove] = useState(false); const [draftReady, setDraftReady] = useState(false);
  const displayedCover = useMemo(() => pendingRemove ? null : (previewUrl ?? profile.cover_image_url), [pendingRemove, previewUrl, profile.cover_image_url]);
  const load = useCallback(async () => {
    setLoading(true); setError("");
    const { data: store, error: storeError } = await supabase.from("stores").select("id,name,short_description,cover_image_url,address_street,address_number,address_neighborhood,address_city,address_complement,address_reference,maps_url,whatsapp,timezone").eq("slug", storeSlug).single();
    if (storeError || !store) { setError("Não foi possível carregar as informações da unidade."); setLoading(false); return; }
    const [{ data: settings, error: settingsError }, { data: weeklyRows }, { data: exceptionRows }] = await Promise.all([
      supabase.from("store_settings").select("open_time,close_time,force_closed,temporary_closed_until,temporary_close_reason,auto_close_enabled,auto_close_after_hours").eq("store_id", store.id).maybeSingle(),
      supabase.from("store_operating_hours").select("weekday,is_enabled,open_time,close_time").eq("store_id", store.id).order("weekday"),
      supabase.from("store_schedule_exceptions").select("exception_date,is_closed,open_time,close_time,reason").eq("store_id", store.id).order("exception_date"),
    ]);
    if (settingsError) setError("Não foi possível carregar os horários.");
    const remote = { ...empty, ...store, open_time: settings?.open_time ?? empty.open_time, close_time: settings?.close_time ?? empty.close_time, force_closed: Boolean(settings?.force_closed) } as Profile;
    let nextProfile = remote;
    try { const raw = window.localStorage.getItem(draftKey(storeSlug)); if (raw) { const draft = JSON.parse(raw) as Partial<Draft>; nextProfile = { ...remote, ...draft, cover_image_url: remote.cover_image_url }; setMessage("Rascunho local recuperado. Confira os campos antes de salvar."); } } catch { /* armazenamento local opcional */ }
    setProfile(nextProfile); setDraftReady(true); setLoading(false);
    setSchedule((weeklyRows?.length === 7 ? weeklyRows : defaultSchedule(settings?.open_time ?? nextProfile.open_time, settings?.close_time ?? nextProfile.close_time)) as ScheduleDay[]);
    setExceptions((exceptionRows ?? []) as ScheduleException[]);
    setTemporaryUntil(settings?.temporary_closed_until ? new Date(settings.temporary_closed_until).toISOString().slice(0, 16) : "");
    setTemporaryReason(settings?.temporary_close_reason ?? "");
    setAutoCloseEnabled(settings?.auto_close_enabled === true);
    setAutoCloseHours(Number(settings?.auto_close_after_hours ?? 5));
  }, [storeSlug]);
  useEffect(() => { const timer = window.setTimeout(() => void load(), 0); return () => window.clearTimeout(timer); }, [load]);
  useEffect(() => { if (!draftReady || loading) return; try { window.localStorage.setItem(draftKey(storeSlug), JSON.stringify(editableDraft(profile))); } catch { /* proteção adicional */ } }, [draftReady, loading, profile, storeSlug]);
  useEffect(() => () => { if (previewUrl) URL.revokeObjectURL(previewUrl); }, [previewUrl]);
  const update = (key: keyof Profile, value: string | boolean) => { setProfile((current) => ({ ...current, [key]: value })); setError(""); };
  function selectCover(file: File) {
    setCoverError("");
    if (!/^image\/(jpeg|png|webp|gif)$/.test(file.type)) { setCoverError("Escolha uma imagem JPEG, PNG, WebP ou GIF."); return; }
    if (file.size <= 0 || file.size > 5 * 1024 * 1024) { setCoverError("A imagem deve ter no máximo 5 MB."); return; }
    if (previewUrl) URL.revokeObjectURL(previewUrl); setPendingFile(file); setPreviewUrl(URL.createObjectURL(file)); setPendingRemove(false); setMessage("Foto selecionada. Clique em Salvar configurações para confirmar.");
  }
  async function saveCover() {
    if (pendingRemove) {
      const response = await fetch("/api/admin/store-images", { method: "DELETE", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ storeSlug }) }); const result = await response.json() as { ok: boolean; error?: string }; if (!response.ok || !result.ok) throw new Error(result.error || "Não foi possível remover a foto."); return;
    }
    if (!pendingFile) return;
    const data = new FormData(); data.set("storeSlug", storeSlug); data.set("file", pendingFile); const response = await fetch("/api/admin/store-images", { method: "POST", body: data }); const result = await response.json() as { ok: boolean; error?: string }; if (!response.ok || !result.ok) throw new Error(result.error || "Não foi possível enviar a foto.");
  }
  async function save() {
    setSaving(true); setUploading(Boolean(pendingFile || pendingRemove)); setMessage(""); setError(""); setCoverError("");
    try {
      const result = await updateStoreProfileAction({ ...profile }, storeSlug); if (!result.ok) { setError(result.error); return; }
      const scheduleResult = await updateStoreScheduleAction({ weekly: schedule, exceptions, temporary_closed_until: temporaryUntil ? localDateTimeInZoneToIso(temporaryUntil, profile.timezone) : null, temporary_close_reason: temporaryReason, force_closed: profile.force_closed }, storeSlug);
      if (!scheduleResult.ok) { setError(scheduleResult.error); return; }
      const autoCloseResult = await updateAutoCloseSettingsAction({ enabled: autoCloseEnabled, after_hours: autoCloseHours }, storeSlug);
      if (!autoCloseResult.ok) { setError(autoCloseResult.error); return; }
      try { await saveCover(); } catch (coverSaveError) { setCoverError(coverSaveError instanceof Error ? coverSaveError.message : "Não foi possível salvar a foto."); return; }
      if (pendingFile && previewUrl) URL.revokeObjectURL(previewUrl); setPendingFile(null); setPreviewUrl(null); setPendingRemove(false); setDraftReady(false); try { window.localStorage.removeItem(draftKey(storeSlug)); } catch { /* opcional */ }
      setMessage("Configurações salvas para esta unidade."); await load();
      try { window.localStorage.removeItem(draftKey(storeSlug)); } catch { /* opcional */ }
    } catch { setError("Não foi possível salvar as configurações. Seus campos foram preservados."); } finally { setUploading(false); setSaving(false); }
  }
  function requestRemoveCover() { setRemoveOpen(false); setPendingRemove(true); setPendingFile(null); if (previewUrl) URL.revokeObjectURL(previewUrl); setPreviewUrl(null); setCoverError(""); setMessage("A remoção foi selecionada. Clique em Salvar configurações para confirmar."); }
  return <main style={ui.appBg}><ConfirmDialog open={removeOpen} title="Remover foto da unidade" message="A unidade voltará a usar a imagem padrão. Os produtos não serão alterados." confirmLabel="Remover foto" destructive onConfirm={requestRemoveCover} onCancel={() => setRemoveOpen(false)} /><Toast message={message} onDismiss={() => setMessage("")} /><section style={ui.page}>
    <header className="admin-page-header"><div><p className="eyebrow">Unidade {storeSlug}</p><h1 style={ui.title}>Configurações da loja</h1><p style={ui.subtitle}>Informações públicas, contato e horários desta unidade.</p></div><span className="status-badge">{profile.force_closed ? "Fechada temporariamente" : "Funcionamento normal"}</span></header>
    {error ? <p className="feedback feedback--error" role="alert">{error}</p> : null}
    <section className="admin-card" style={{ marginTop: 16 }}><h2>Identificação da unidade</h2><div className="form-grid"><label className="field">Nome de apresentação<input value={profile.name} onChange={(e) => update("name", e.target.value)} /></label><label className="field field--wide">Descrição curta (opcional)<textarea rows={2} value={profile.short_description ?? ""} onChange={(e) => update("short_description", e.target.value)} /></label></div><div className="store-cover-editor"><div className="store-cover-preview">{displayedCover ? <img src={displayedCover} alt="Prévia da unidade" /> : <span aria-hidden="true">🍧</span>}</div><div><strong>Foto de apresentação</strong><p className="field-hint">JPEG, PNG, WebP ou GIF, até 5 MB. A seleção só será enviada ao salvar.</p><input id="store-cover" type="file" accept="image/jpeg,image/png,image/webp,image/gif" hidden onChange={(e) => { const file = e.target.files?.[0]; if (file) selectCover(file); e.currentTarget.value = ""; }} /><label htmlFor="store-cover" className="btn btn--secondary" style={{ display: "inline-block", cursor: "pointer", marginRight: 8 }}>{pendingFile ? "Trocar foto" : "Escolher foto"}</label>{profile.cover_image_url && !pendingRemove ? <button type="button" className="btn btn--ghost" onClick={() => setRemoveOpen(true)} disabled={saving || uploading}>Remover</button> : null}{coverError ? <p className="feedback feedback--error" role="alert" style={{ marginTop: 10 }}>{coverError}</p> : null}</div></div></section>
    <section className="admin-card" style={{ marginTop: 16 }}><h2>Localização</h2><div className="form-grid"><label className="field">Rua<input value={profile.address_street ?? ""} onChange={(e) => update("address_street", e.target.value)} /></label><label className="field">Número<input value={profile.address_number ?? ""} onChange={(e) => update("address_number", e.target.value)} /></label><label className="field">Bairro<input value={profile.address_neighborhood ?? ""} onChange={(e) => update("address_neighborhood", e.target.value)} /></label><label className="field">Cidade<input value={profile.address_city ?? ""} onChange={(e) => update("address_city", e.target.value)} /></label><label className="field">Complemento<input value={profile.address_complement ?? ""} onChange={(e) => update("address_complement", e.target.value)} /></label><label className="field">Ponto de referência<input value={profile.address_reference ?? ""} onChange={(e) => update("address_reference", e.target.value)} /></label><label className="field field--wide">Link do Google Maps (opcional)<input type="url" placeholder="https://maps.google.com/..." value={profile.maps_url ?? ""} onChange={(e) => update("maps_url", e.target.value)} /></label></div></section>
    <section className="admin-card" style={{ marginTop: 16 }}><h2>Contato</h2><div className="form-grid"><label className="field">WhatsApp para pedidos<input inputMode="tel" placeholder="(85) 9 9999-9999" value={formatPhone(profile.whatsapp ?? "")} onChange={(e) => update("whatsapp", e.target.value.replace(/\D/g, ""))} /><small className="field-hint">Use o número com DDD. Ele será usado somente para esta unidade.</small></label><div className="field"><span>Testar WhatsApp</span><p className="field-hint">O botão de teste abre uma conversa sem criar pedido.</p><a className="btn btn--secondary" href={profile.whatsapp ? `https://wa.me/${profile.whatsapp.replace(/\D/g, "")}?text=${encodeURIComponent(`Teste de atendimento da unidade ${profile.name}`)}` : undefined} target="_blank" rel="noreferrer" aria-disabled={!profile.whatsapp} onClick={(e) => { if (!profile.whatsapp) e.preventDefault(); }}>{profile.whatsapp ? "Abrir teste" : "Cadastre um número"}</a></div></div></section>
    <section className="admin-card" style={{ marginTop: 16 }}><h2>Funcionamento semanal</h2><p className="field-hint">Fuso desta unidade: {profile.timezone}. Cada dia pode ter horário próprio, inclusive períodos que atravessam a meia-noite.</p><div style={{ display: "grid", gap: 10 }}>{schedule.map((day) => <div key={day.weekday} className="form-grid" style={{ alignItems: "end" }}><label className="check-field"><input type="checkbox" checked={day.is_enabled} onChange={(e) => setSchedule((current) => current.map((item) => item.weekday === day.weekday ? { ...item, is_enabled: e.target.checked } : item))} /> {dayNames[day.weekday]}</label><label className="field">Abertura<input type="time" value={day.open_time} disabled={!day.is_enabled} onChange={(e) => setSchedule((current) => current.map((item) => item.weekday === day.weekday ? { ...item, open_time: e.target.value } : item))} /></label><label className="field">Fechamento<input type="time" value={day.close_time} disabled={!day.is_enabled} onChange={(e) => setSchedule((current) => current.map((item) => item.weekday === day.weekday ? { ...item, close_time: e.target.value } : item))} /></label><button type="button" className="btn btn--ghost" onClick={() => setSchedule((current) => current.map((item) => item.weekday === day.weekday ? item : { ...item, is_enabled: day.is_enabled, open_time: day.open_time, close_time: day.close_time }))}>Copiar para todos</button></div>)}</div><div className="form-actions"><button type="button" className="btn btn--secondary" onClick={() => setSchedule((current) => current.map((item) => ({ ...item, is_enabled: true, open_time: current[1]?.open_time ?? item.open_time, close_time: current[1]?.close_time ?? item.close_time })))}>Aplicar horário de segunda a todos</button></div></section>
    <section className="admin-card" style={{ marginTop: 16 }}><h2>Fechamentos e datas especiais</h2><p className="field-hint">Use uma exceção para feriados ou horários diferentes. O calendário volta à programação semanal depois da data.</p><div className="form-grid"><label className="field">Data<input type="date" value={exceptionDraft.exception_date} onChange={(e) => setExceptionDraft((current) => ({ ...current, exception_date: e.target.value }))} /></label><label className="check-field"><input type="checkbox" checked={exceptionDraft.is_closed} onChange={(e) => setExceptionDraft((current) => ({ ...current, is_closed: e.target.checked }))} /> Fechado nesta data</label><label className="field">Abertura<input type="time" disabled={exceptionDraft.is_closed} value={exceptionDraft.open_time ?? ""} onChange={(e) => setExceptionDraft((current) => ({ ...current, open_time: e.target.value }))} /></label><label className="field">Fechamento<input type="time" disabled={exceptionDraft.is_closed} value={exceptionDraft.close_time ?? ""} onChange={(e) => setExceptionDraft((current) => ({ ...current, close_time: e.target.value }))} /></label><label className="field field--wide">Motivo (opcional)<input value={exceptionDraft.reason ?? ""} onChange={(e) => setExceptionDraft((current) => ({ ...current, reason: e.target.value }))} /></label></div><button type="button" className="btn btn--secondary" onClick={() => { if (!exceptionDraft.exception_date) return; setExceptions((current) => [...current.filter((item) => item.exception_date !== exceptionDraft.exception_date), exceptionDraft]); setExceptionDraft({ exception_date: "", is_closed: true, open_time: "18:00", close_time: "23:30", reason: "" }); }}>Adicionar data especial</button>{exceptions.length ? <ul className="admin-list" style={{ marginTop: 14 }}>{exceptions.map((item) => <li key={item.exception_date}><strong>{item.exception_date}</strong> — {item.is_closed ? "fechado" : `${item.open_time}–${item.close_time}`}{item.reason ? ` · ${item.reason}` : ""}<button type="button" className="btn btn--ghost" onClick={() => setExceptions((current) => current.filter((candidate) => candidate.exception_date !== item.exception_date))}>Remover</button></li>)}</ul> : null}</section>
    <section className="admin-card" style={{ marginTop: 16 }}><h2>Fechamento temporário</h2><div className="form-grid"><label className="check-field"><input type="checkbox" checked={profile.force_closed} onChange={(e) => update("force_closed", e.target.checked)} /> Fechar até reabrir manualmente</label><label className="field">Fechar até (opcional)<input type="datetime-local" value={temporaryUntil} onChange={(e) => setTemporaryUntil(e.target.value)} /></label><label className="field field--wide">Motivo exibido ao cliente<input value={temporaryReason} onChange={(e) => setTemporaryReason(e.target.value)} /></label></div><div className="form-actions"><button type="button" className="btn btn--ghost" onClick={() => { const parts = new Intl.DateTimeFormat("en-CA", { timeZone: profile.timezone, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(new Date()); const date = `${parts.find((part) => part.type === "year")?.value}-${parts.find((part) => part.type === "month")?.value}-${parts.find((part) => part.type === "day")?.value}`; setTemporaryUntil(`${date}T23:59`); }}>Fechar pelo restante do dia</button><button type="button" className="btn btn--primary" disabled={saving || loading} onClick={() => void save()}>{saving ? (uploading ? "Salvando foto…" : "Salvando…") : "Salvar configurações"}</button></div></section>
  </section></main>;
}

function formatPhone(value: string) { const all = value.replace(/\D/g, ""); const hasCountry = all.startsWith("55") && all.length > 11; const digits = (hasCountry ? all.slice(2) : all).slice(0, 11); if (digits.length <= 2) return hasCountry ? `+55 ${digits}` : digits; if (digits.length <= 7) return `${hasCountry ? "+55 " : ""}(${digits.slice(0, 2)}) ${digits.slice(2)}`; return `${hasCountry ? "+55 " : ""}(${digits.slice(0, 2)}) ${digits.slice(2, 7)}-${digits.slice(7)}`; }

function localDateTimeInZoneToIso(value: string, timeZone: string) {
  const naive = new Date(`${value}:00Z`);
  if (Number.isNaN(naive.getTime())) return value;
  const parts = new Intl.DateTimeFormat("en-US", { timeZone, year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit", hour12: false }).formatToParts(naive);
  const get = (type: string) => Number(parts.find((part) => part.type === type)?.value ?? 0);
  const zonedAsUtc = Date.UTC(get("year"), get("month") - 1, get("day"), get("hour") % 24, get("minute"), get("second"));
  return new Date(naive.getTime() - (zonedAsUtc - naive.getTime())).toISOString();
}
