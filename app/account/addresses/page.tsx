"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { saveAddressAction, updateAddressAction, deleteAddressAction } from "../actions";
import { getStoreSlugFromPathname } from "@/lib/store-client";
import { ui } from "@/lib/ui";

type Address = { id: string; label: string; street: string; number: string; neighborhood: string; complement: string | null; reference: string | null; is_default: boolean };
type Form = { label: string; street: string; number: string; neighborhood: string; complement: string; reference: string; isDefault: boolean };
const emptyForm: Form = { label: "Casa", street: "", number: "", neighborhood: "", complement: "", reference: "", isDefault: false };

export default function AddressesPage() {
  const storeSlug = getStoreSlugFromPathname(usePathname());
  const [addresses, setAddresses] = useState<Address[]>([]); const [form, setForm] = useState<Form>(emptyForm); const [editing, setEditing] = useState<string | null>(null); const [message, setMessage] = useState("");
  async function load() { const { data } = await supabase.from("saved_addresses").select("id,label,street,number,neighborhood,complement,reference,is_default").order("created_at", { ascending: false }); setAddresses((data ?? []) as Address[]); }
  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, []);
  function edit(address: Address) { setEditing(address.id); setForm({ label: address.label, street: address.street, number: address.number, neighborhood: address.neighborhood, complement: address.complement ?? "", reference: address.reference ?? "", isDefault: address.is_default }); }
  async function save() { const result = editing ? await updateAddressAction(storeSlug, editing, form) : await saveAddressAction(storeSlug, form); setMessage(result.ok ? "Endereço salvo." : result.error); if (result.ok) { setEditing(null); setForm(emptyForm); await load(); } }
  async function remove(id: string) { const result = await deleteAddressAction(id); setMessage(result.ok ? "Endereço excluído." : result.error); if (result.ok) await load(); }
  return <main style={ui.appBg}><section style={ui.pageNarrow}><h1 style={ui.title}>Meus endereços</h1><section style={ui.section}><input placeholder="Apelido" value={form.label} onChange={(e) => setForm({ ...form, label: e.target.value })} style={ui.input} /><input placeholder="Rua" value={form.street} onChange={(e) => setForm({ ...form, street: e.target.value })} style={ui.input} /><input placeholder="Número" value={form.number} onChange={(e) => setForm({ ...form, number: e.target.value })} style={ui.input} /><input placeholder="Bairro" value={form.neighborhood} onChange={(e) => setForm({ ...form, neighborhood: e.target.value })} style={ui.input} /><input placeholder="Complemento" value={form.complement} onChange={(e) => setForm({ ...form, complement: e.target.value })} style={ui.input} /><input placeholder="Referência" value={form.reference} onChange={(e) => setForm({ ...form, reference: e.target.value })} style={ui.input} /><label style={{ color: "#fff" }}><input type="checkbox" checked={form.isDefault} onChange={(e) => setForm({ ...form, isDefault: e.target.checked })} /> Principal</label><div style={{ display: "flex", gap: 8 }}><button onClick={save} style={ui.buttonPrimary}>{editing ? "Atualizar endereço" : "Salvar endereço"}</button>{editing ? <button onClick={() => { setEditing(null); setForm(emptyForm); }} style={ui.buttonSecondary}>Cancelar</button> : null}</div>{message ? <p style={ui.subtitle}>{message}</p> : null}</section><div style={{ display: "grid", gap: 10 }}>{addresses.map((address) => <div key={address.id} style={ui.card}><b style={{ color: "#fff" }}>{address.label}{address.is_default ? " • principal" : ""}</b><div style={ui.subtitle}>{address.street}, {address.number} — {address.neighborhood}</div><div style={{ display: "flex", gap: 8 }}><button onClick={() => edit(address)} style={ui.buttonSecondary}>Editar</button><button onClick={() => remove(address.id)} style={ui.buttonSecondary}>Excluir</button></div></div>)}</div></section></main>;
}
