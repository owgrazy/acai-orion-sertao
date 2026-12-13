"use client";

import { useState } from "react";
import { createStoreAction } from "../../actions";
import { ui } from "@/lib/ui";

export default function NewStorePage() { const [name, setName] = useState(""); const [slug, setSlug] = useState(""); const [message, setMessage] = useState(""); async function save() { const result = await createStoreAction({ name, slug }); setMessage(result.ok ? "Unidade criada e indisponível para pedidos." : result.error); } return <main style={ui.appBg}><section style={ui.pageNarrow}><h1 style={ui.title}>Nova unidade</h1><section style={ui.section}><p style={ui.subtitle}>A unidade nasce ativa para administração, mas bloqueada para pedidos até a configuração comercial e ativação explícita.</p><input placeholder="Nome" value={name} onChange={(e) => setName(e.target.value)} style={ui.input} /><input placeholder="slug (ex.: taiba)" value={slug} onChange={(e) => setSlug(e.target.value)} style={ui.input} /><button onClick={save} style={ui.buttonPrimary}>Criar unidade</button>{message ? <p style={ui.subtitle}>{message}</p> : null}</section></section></main>; }
