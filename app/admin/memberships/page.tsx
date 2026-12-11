"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { upsertStoreMembershipAction } from "../actions";
import { ui } from "@/lib/ui";

type Store = { id: string; name: string; slug: string };
type Profile = { id: string; full_name: string | null; phone: string | null };

export default function MembershipsPage() {
  const [stores, setStores] = useState<Store[]>([]);
  const [profiles, setProfiles] = useState<Profile[]>([]);
  const [storeId, setStoreId] = useState("");
  const [profileId, setProfileId] = useState("");
  const [role, setRole] = useState("manager");
  const [message, setMessage] = useState("");
  useEffect(() => { void (async () => {
    const [{ data: storeRows }, { data: profileRows }] = await Promise.all([
      supabase.from("stores").select("id,name,slug").order("name"),
      supabase.from("profiles").select("id,full_name,phone").order("full_name"),
    ]);
    setStores((storeRows ?? []) as Store[]); setProfiles((profileRows ?? []) as Profile[]);
  })(); }, []);
  async function save() {
    const result = await upsertStoreMembershipAction({ storeId, profileId, role });
    setMessage(result.ok ? "Associação salva." : result.error);
  }
  return <main style={ui.appBg}><section style={ui.pageNarrow}><h1 style={ui.title}>Administradores por unidade</h1>
    <section style={ui.section}><label style={{ color: "#fff" }}>Loja<select value={storeId} onChange={(e) => setStoreId(e.target.value)} style={ui.input}><option value="">Selecione</option>{stores.map((store) => <option key={store.id} value={store.id}>{store.name} ({store.slug})</option>)}</select></label>
      <label style={{ color: "#fff" }}>Perfil<select value={profileId} onChange={(e) => setProfileId(e.target.value)} style={ui.input}><option value="">Selecione</option>{profiles.map((profile) => <option key={profile.id} value={profile.id}>{profile.full_name || profile.phone || profile.id}</option>)}</select></label>
      <label style={{ color: "#fff" }}>Papel<select value={role} onChange={(e) => setRole(e.target.value)} style={ui.input}><option value="owner">owner</option><option value="admin">admin</option><option value="manager">manager</option></select></label>
      <button onClick={save} style={ui.buttonPrimary} disabled={!storeId || !profileId}>Salvar associação</button>
      {message ? <p style={{ color: "#ddd0f6" }}>{message}</p> : null}
    </section></section></main>;
}
