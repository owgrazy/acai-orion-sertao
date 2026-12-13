"use client";

import { useEffect, useState } from "react";
import { usePathname } from "next/navigation";
import AppHeader from "@/components/AppHeader";
import { supabase } from "@/lib/supabaseClient";
import { ui } from "@/lib/ui";
import { getStoreSlugFromPathname, storePath } from "@/lib/store-client";

export default function AccountPage() {
  const storeSlug = getStoreSlugFromPathname(usePathname());
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const [ok, setOk] = useState("");

  const [email, setEmail] = useState("");
  const [fullName, setFullName] = useState("");
  const [phone, setPhone] = useState("");
  const [originStore, setOriginStore] = useState<{ name: string; slug: string } | null>(null);
  const [preferredStore, setPreferredStore] = useState("");
  const [stores, setStores] = useState<{ id: string; name: string; slug: string }[]>([]);

  async function loadProfile() {
    setLoading(true);
    setErr("");
    setOk("");

    const { data: authData } = await supabase.auth.getUser();
    const user = authData?.user;

    if (!user) {
      setLoading(false);
      setErr("Você precisa estar logado para acessar sua conta.");
      return;
    }

    setEmail(user.email || "");

    const { data, error } = await supabase
      .from("profiles")
      .select("full_name, phone, preferred_store_id, origin_store_id")
      .eq("id", user.id)
      .maybeSingle();

    setLoading(false);

    if (error) {
      setErr(error.message);
      return;
    }

    setFullName(data?.full_name || "");
    setPhone(data?.phone || "");
    setPreferredStore(data?.preferred_store_id || "");
    const { data: storeRows } = await supabase.from("stores").select("id,name,slug").eq("is_active", true).order("name");
    const availableStores = (storeRows || []) as { id: string; name: string; slug: string }[];
    setStores(availableStores);
    setOriginStore(availableStores.find((store) => store.id === data?.origin_store_id) || null);
  }

  useEffect(() => {
    const timer = window.setTimeout(() => void loadProfile(), 0);
    return () => window.clearTimeout(timer);
  }, []); // Profile is loaded once when the account screen mounts.

  async function saveProfile() {
    setSaving(true);
    setErr("");
    setOk("");

    const { data: authData } = await supabase.auth.getUser();
    const user = authData?.user;

    if (!user) {
      setSaving(false);
      setErr("Você precisa estar logado.");
      return;
    }

    const profileFields = {
      full_name: fullName.trim() || null,
      phone: phone.trim() || null,
    };

    const { data: existing, error: lookupError } = await supabase
      .from("profiles")
      .select("id")
      .eq("id", user.id)
      .maybeSingle();

    const { error } = lookupError
      ? { error: lookupError }
      : existing
        ? await supabase.from("profiles").update(profileFields).eq("id", user.id)
        : await supabase.from("profiles").insert({ id: user.id, ...profileFields });

    setSaving(false);

    if (error) {
      setErr(error.message);
      return;
    }

    const { error: preferenceError } = await supabase.rpc("set_preferred_store", { p_store_id: preferredStore || null });
    if (preferenceError) {
      setSaving(false);
      setErr("Seus dados foram salvos, mas não foi possível atualizar a unidade preferida.");
      return;
    }

    setOk("Dados salvos com sucesso.");
  }

  return (
    <>
      <AppHeader />

      <main style={ui.appBg}>
        <section style={ui.pageNarrow}>
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
            <h1 style={ui.title}>Minha conta</h1>
            <a href={storePath(storeSlug, "/menu")} style={{ textDecoration: "underline", fontSize: 14, color: "#e9dcff" }}>
              Voltar ao menu
            </a>
          </header>
          <p><a href={storePath(storeSlug, "/account/addresses")} style={{ color: "#e9dcff" }}>Gerenciar meus endereços</a></p>

          {loading ? <p style={{ marginTop: 14, opacity: 0.75 }}>Carregando…</p> : null}
          {err ? <p style={{ marginTop: 14, color: "#ff8f8f" }}>{err}</p> : null}
          {ok ? <p style={{ marginTop: 14, color: "#8ff0b2" }}>{ok}</p> : null}

          {!loading && !err ? (
            <section style={ui.section}>
              <label style={{ display: "grid", gap: 6 }}>
                Email
                <input value={email} readOnly style={ui.inputReadonly} />
              </label>

              <label style={{ display: "grid", gap: 6, marginTop: 12 }}>
                Nome
                <input
                  value={fullName}
                  onChange={(e) => setFullName(e.target.value)}
                  placeholder="Seu nome"
                  style={ui.input}
                />
              </label>

              <label style={{ display: "grid", gap: 6, marginTop: 12 }}>
                Telefone / WhatsApp
                <input
                  value={phone}
                  onChange={(e) => setPhone(e.target.value)}
                  placeholder="Ex: (85) 9 9999-9999"
                  style={ui.input}
                />
              </label>

              <button
                onClick={saveProfile}
                disabled={saving}
                style={{
                  ...ui.buttonPrimary,
                  marginTop: 14,
                  opacity: saving ? 0.7 : 1,
                  cursor: saving ? "not-allowed" : "pointer",
                }}
              >
                {saving ? "Salvando..." : "Salvar dados"}
              </button>
              <label style={{ display: "grid", gap: 6, marginTop: 14 }}>
                Unidade preferida
                <select value={preferredStore} onChange={(e) => setPreferredStore(e.target.value)} style={ui.input}>
                  <option value="">Escolher depois</option>
                  {stores.map((store) => <option key={store.id} value={store.id}>{store.name}</option>)}
                </select>
                <span style={{ fontSize: 12, color: "var(--text-secondary)" }}>{originStore ? `Unidade de origem: ${originStore.name}. Você pode trocar a preferência quando quiser.` : "Nenhuma unidade de origem foi registrada para esta conta."}</span>
              </label>
            </section>
          ) : null}
        </section>
      </main>
    </>
  );
}
