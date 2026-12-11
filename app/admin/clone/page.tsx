"use client";

import { useEffect, useState } from "react";
import { supabase } from "@/lib/supabaseClient";
import { cloneStoreCatalogAction } from "../actions";
import { ui } from "@/lib/ui";

type Store = { slug: string; name: string };
export default function CloneCatalogPage() {
  const [stores, setStores] = useState<Store[]>([]); const [source, setSource] = useState(""); const [target, setTarget] = useState(""); const [message, setMessage] = useState("");
  useEffect(() => { void (async () => { const { data } = await supabase.from("stores").select("slug,name").order("name"); setStores((data ?? []) as Store[]); })(); }, []);
  async function clone() { setMessage("Clonando…"); const result = await cloneStoreCatalogAction(source, target); setMessage(result.ok ? "Catálogo clonado com IDs independentes." : result.error); }
  return <main style={ui.appBg}><section style={ui.pageNarrow}><h1 style={ui.title}>Clonar catálogo</h1><section style={ui.section}><p style={ui.subtitle}>Somente catálogo e imagens. Clientes, pedidos, áreas e configurações nunca são copiados.</p>
    <label style={{ color: "#fff" }}>Origem<select value={source} onChange={(e) => setSource(e.target.value)} style={ui.input}><option value="">Selecione</option>{stores.map((store) => <option key={store.slug} value={store.slug}>{store.name}</option>)}</select></label>
    <label style={{ color: "#fff" }}>Destino<select value={target} onChange={(e) => setTarget(e.target.value)} style={ui.input}><option value="">Selecione</option>{stores.map((store) => <option key={store.slug} value={store.slug}>{store.name}</option>)}</select></label>
    <button onClick={clone} style={ui.buttonPrimary} disabled={!source || !target || source === target}>Clonar catálogo</button>{message ? <p style={{ color: "#ddd0f6" }}>{message}</p> : null}
  </section></section></main>;
}
