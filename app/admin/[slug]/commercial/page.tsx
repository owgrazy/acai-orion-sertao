"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import { useParams } from "next/navigation";
import { supabase } from "@/lib/supabaseClient";
import { estimateWeightGrams, nextCommercialSuggestion, selectCommercialTier } from "@/lib/commercial";
import {
  getCommercialSalesSettingsAction,
  listCommercialConfigurationsAction,
  saveCommercialConfigurationAction,
  setCommercialConfigurationEnabledAction,
  setCommercialSalesEnabledAction,
} from "../../actions";

type Tier = { threshold_cents: number; included_extras: number; linked_product_id?: string | null; threshold_input?: string; included_input?: string };
type Product = { id: string; name: string; type: string; size_ml: number | null };
type Group = { name: string; description: string; required: boolean; min_choices: number; max_choices: number; allow_repeat: boolean; extra_price_cents: number; enabled: boolean; sort_order: number; option_ids: string[] };
type RawGroup = Omit<Group, "option_ids" | "description"> & { description: string | null; commercial_selection_options?: Array<{ product_id: string }> | null };
type Config = { id?: string; slug: string; name: string; description?: string | null; product_group: string; enabled: boolean; price_per_kg: number; custom_min_cents: number; custom_max_cents: number | null; extra_price_cents: number; show_weight_estimate: boolean; tier_mode: "manual" | "automatic"; guidance_text?: string | null; sort_order: number; selection_rules?: Record<string, unknown>; legacy_tiers?: Tier[] };

const blankConfig: Config = { slug: "acai", name: "Açaí", description: "", product_group: "acai", enabled: false, price_per_kg: 51.99, custom_min_cents: 500, custom_max_cents: null, extra_price_cents: 200, show_weight_estimate: false, tier_mode: "automatic", guidance_text: "", sort_order: 0, selection_rules: { max_flavors: 3 } };

function moneyInput(valueCents: number | null | undefined) {
  return valueCents == null ? "" : (valueCents / 100).toFixed(2).replace(".", ",");
}

function numberInput(value: number | null | undefined) {
  return value == null ? "" : Number(value).toFixed(2).replace(".", ",");
}

function formatCents(cents: number | null | undefined) {
  return cents == null ? "Calculado pelos tamanhos disponíveis" : (cents / 100).toLocaleString("pt-BR", { style: "currency", currency: "BRL" });
}

function parseReais(value: string) {
  const raw = value.trim().replace(/[^0-9,.-]/g, "");
  const normalized = raw.includes(",")
    ? raw.replace(/\./g, "").replace(",", ".")
    : raw.split(".").length > 2
      ? raw.replace(/\./g, "")
      : (() => { const [whole, fraction] = raw.split("."); return fraction && fraction.length <= 2 ? `${whole}.${fraction}` : raw.replace(/\./g, ""); })();
  const number = Number(normalized);
  return Number.isFinite(number) ? Math.round(number * 100) : 0;
}

function groupOrigin(name: string, productGroup: string) {
  const label = name.toLocaleLowerCase("pt-BR");
  if (label.includes("sorvete") || label.includes("sabor")) return { label: "Sabores de sorvete", types: ["sorvete_flavor"] };
  if (label.includes("açaí") || label.includes("acai") || label.includes("tipo")) return { label: "Tipos de açaí", types: ["acai_type"] };
  if (label.includes("adicional") || label.includes("extra")) return { label: "Adicionais", types: ["extra"] };
  if (productGroup === "sorvete") return { label: "Sabores de sorvete", types: ["sorvete_flavor"] };
  if (productGroup === "mix") return { label: "Produtos elegíveis da unidade", types: ["acai_type", "sorvete_flavor", "extra"] };
  return { label: "Produtos elegíveis da unidade", types: ["acai_type", "extra"] };
}

export default function CommercialPage() {
  const { slug } = useParams<{ slug: string }>();
  const [configs, setConfigs] = useState<Config[]>([]);
  const [config, setConfig] = useState<Config>(blankConfig);
  const [tiers, setTiers] = useState<Tier[]>([]);
  const [groups, setGroups] = useState<Group[]>([]);
  const [products, setProducts] = useState<Product[]>([]);
  const [activeTab, setActiveTab] = useState<"rules" | "groups">("rules");
  const [message, setMessage] = useState("");
  const [saving, setSaving] = useState(false);
  const [simulation, setSimulation] = useState("23,00");
  const [advancedOpen, setAdvancedOpen] = useState(false);
  const [editingId, setEditingId] = useState<string | null>(null);
  const [savedSnapshot, setSavedSnapshot] = useState<{ config: Config; tiers: Tier[]; groups: Group[] } | null>(null);
  const [customSalesEnabled, setCustomSalesEnabled] = useState(false);
  const [globalSaving, setGlobalSaving] = useState(false);
  const [pricePerKgInput, setPricePerKgInput] = useState(numberInput(blankConfig.price_per_kg));
  const [minimumInput, setMinimumInput] = useState(moneyInput(blankConfig.custom_min_cents));
  const [extraPriceInput, setExtraPriceInput] = useState(moneyInput(blankConfig.extra_price_cents));

  const load = useCallback(async (requestedId?: string) => {
    const [listed, global] = await Promise.all([listCommercialConfigurationsAction(slug), getCommercialSalesSettingsAction(slug)]);
    if (!listed.ok) { setMessage(listed.error); return; }
    if (global.ok) setCustomSalesEnabled(global.enabled);
    const nextConfigs = listed.configurations as Config[];
    setConfigs(nextConfigs);
    const selected = nextConfigs.find((item) => (item.id ?? item.slug) === requestedId) ?? nextConfigs[0];
    if (!selected) { setConfig(blankConfig); setEditingId(null); setTiers([]); setGroups([]); setSavedSnapshot(null); return; }
    setConfig(selected);
    setPricePerKgInput(numberInput(selected.price_per_kg));
    setMinimumInput(moneyInput(selected.custom_min_cents));
    setExtraPriceInput(moneyInput(selected.extra_price_cents));
    setEditingId(selected.id ?? null);
    const { data: store } = await supabase.from("stores").select("id").eq("slug", slug).maybeSingle();
    if (!store) return;
    const [{ data: productRows }, { data: tierRows }, { data: groupRows }] = await Promise.all([
      supabase.from("products").select("id,name,type,size_ml").eq("store_id", store.id).order("sort_order"),
      supabase.from("commercial_configuration_tiers").select("threshold_cents,included_extras,linked_product_id").eq("configuration_id", selected.id ?? "").order("threshold_cents"),
      supabase.from("commercial_selection_groups").select("name,description,required,min_choices,max_choices,allow_repeat,extra_price_cents,enabled,sort_order,commercial_selection_options(product_id)").eq("configuration_id", selected.id ?? "").order("sort_order"),
    ]);
    setProducts((productRows ?? []) as Product[]);
    setTiers(selected.id ? (tierRows ?? []) as Tier[] : selected.legacy_tiers ?? []);
    setGroups((groupRows ?? []).map((row: RawGroup) => ({ ...row, description: row.description ?? "", option_ids: Array.isArray(row.commercial_selection_options) ? row.commercial_selection_options.map((item) => item.product_id) : [] })) as Group[]);
    setSavedSnapshot({ config: selected, tiers: selected.id ? (tierRows ?? []) as Tier[] : selected.legacy_tiers ?? [], groups: (groupRows ?? []).map((row: RawGroup) => ({ ...row, description: row.description ?? "", option_ids: Array.isArray(row.commercial_selection_options) ? row.commercial_selection_options.map((item) => item.product_id) : [] })) as Group[] });
  }, [slug]);

  useEffect(() => { const timer = window.setTimeout(() => { void load(); }, 0); return () => window.clearTimeout(timer); }, [load]);
  const sizeProducts = useMemo(() => products.filter((product) => product.type === "size"), [products]);
  const optionProducts = useMemo(() => products.filter((product) => ["extra", "acai_type", "sorvete_flavor"].includes(product.type)), [products]);
  const simulationCents = parseReais(simulation);
  const simulationTier = selectCommercialTier(simulationCents, tiers);
  const simulationNext = nextCommercialSuggestion(simulationCents, tiers);
  const simulationWeight = estimateWeightGrams(simulationCents, config.price_per_kg);
  const maxLabel = formatCents(config.custom_max_cents);
  const update = <K extends keyof Config>(key: K, value: Config[K]) => setConfig((current) => ({ ...current, [key]: value }));
  const currentConfigForComparison = { ...config, price_per_kg: parseReais(pricePerKgInput) / 100, custom_min_cents: parseReais(minimumInput), extra_price_cents: parseReais(extraPriceInput) };
  const hasUnsavedChanges = Boolean(savedSnapshot && JSON.stringify({ config: currentConfigForComparison, tiers, groups }) !== JSON.stringify(savedSnapshot));

  function beginNewRule() {
    setEditingId(null);
    setConfig({ ...blankConfig });
    setTiers([]);
    setGroups([]);
    setPricePerKgInput(numberInput(blankConfig.price_per_kg));
    setMinimumInput(moneyInput(blankConfig.custom_min_cents));
    setExtraPriceInput(moneyInput(blankConfig.extra_price_cents));
    setAdvancedOpen(false);
    setMessage("Nova regra ainda não foi salva.");
  }

  function cancelChanges() {
    if (!savedSnapshot) { void load(); return; }
    setConfig(savedSnapshot.config);
    setTiers(savedSnapshot.tiers);
    setGroups(savedSnapshot.groups);
    setPricePerKgInput(numberInput(savedSnapshot.config.price_per_kg));
    setMinimumInput(moneyInput(savedSnapshot.config.custom_min_cents));
    setExtraPriceInput(moneyInput(savedSnapshot.config.extra_price_cents));
    setEditingId(savedSnapshot.config.id ?? null);
    setMessage("Alterações descartadas.");
  }

  async function save() {
    if (saving) return;
    setSaving(true); setMessage("");
    const normalizedConfig = { ...config, price_per_kg: parseReais(pricePerKgInput) / 100, custom_min_cents: parseReais(minimumInput), extra_price_cents: parseReais(extraPriceInput) };
    const result = await saveCommercialConfigurationAction(slug, { configuration: normalizedConfig, tiers, groups });
    if (!result.ok) { setMessage(result.error); setSaving(false); return; }
    setMessage("Regras salvas com segurança para esta unidade."); await load(result.configurationId); setSaving(false);
  }

  async function toggleGlobalSales() {
    if (globalSaving) return;
    setGlobalSaving(true); setMessage("");
    const result = await setCommercialSalesEnabledAction(slug, !customSalesEnabled);
    if (result.ok) { setCustomSalesEnabled((value) => !value); setMessage(!customSalesEnabled ? "Vendas por valor personalizado ativadas." : "Vendas por valor personalizado desativadas. As configurações foram preservadas."); }
    else setMessage(result.error);
    setGlobalSaving(false);
  }

  async function toggleConfiguration(item: Config) {
    if (!item.id || saving || globalSaving) return;
    const result = await setCommercialConfigurationEnabledAction(slug, item.id, !item.enabled);
    if (!result.ok) { setMessage(result.error); return; }
    setConfigs((current) => current.map((configItem) => configItem.id === item.id ? { ...configItem, enabled: !item.enabled } : configItem));
    if (item.id === editingId) setConfig((current) => ({ ...current, enabled: !item.enabled }));
    setMessage(item.enabled ? "Modalidade desativada." : "Modalidade ativada para esta unidade.");
  }

  return <main className="page admin-page" style={{ maxWidth: 1080, margin: "0 auto", padding: "32px 20px" }}>
    <header className="page-heading"><p className="eyebrow">Unidade {slug}</p><h1>Regras de venda</h1><p>Defina preços, limites e grupos de escolha para esta unidade.</p></header>
    <section className="admin-card" aria-label="Configurações comerciais">
      <div className="commercial-global-toggle" aria-live="polite"><div><strong>Permitir vendas por valor personalizado</strong><p className="field-hint">Desative para ocultar todas as modalidades personalizadas. As regras e os preços continuam guardados para quando você reativar.</p></div><button type="button" className={`switch-control ${customSalesEnabled ? "is-on" : ""}`} aria-pressed={customSalesEnabled} disabled={globalSaving} onClick={() => void toggleGlobalSales()}><span aria-hidden="true" />{customSalesEnabled ? "Ativado" : "Desativado"}</button></div>
      <div className="config-card-grid" aria-label="Modalidades disponíveis">{configs.map((item) => <article className={`commercial-config-card ${item.id === editingId ? "is-active" : ""}`} key={item.id ?? item.slug}><div><strong>{item.name}</strong><span>{item.enabled ? "Ativa individualmente" : "Inativa individualmente"}{!customSalesEnabled ? " · controle geral desligado" : ""}</span><span>{item.price_per_kg.toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}/kg</span></div><div className="commercial-card-actions"><button type="button" className={`switch-control switch-control--small ${item.enabled ? "is-on" : ""}`} aria-pressed={item.enabled} disabled={!item.id || saving || globalSaving} onClick={() => void toggleConfiguration(item)}><span aria-hidden="true" />{item.enabled ? "Ativa" : "Inativa"}</button><button type="button" className="btn btn--ghost" onClick={() => { if (hasUnsavedChanges) { setMessage("Salve ou cancele as alterações antes de trocar de regra."); return; } void load(item.id ?? item.slug); }}>Editar regras</button></div></article>)}</div>
      <div className="admin-toolbar"><label className="field" style={{ minWidth: 260 }}>Modalidade<select value={config.id ?? config.slug} onChange={(event) => { if (hasUnsavedChanges) { setMessage("Salve ou cancele as alterações antes de trocar de regra."); return; } void load(event.target.value); }}><option value="new">Nova modalidade</option>{configs.map((item) => <option key={item.id ?? item.slug} value={item.id ?? item.slug}>{item.name}</option>)}</select></label><button type="button" className="btn btn--secondary" onClick={beginNewRule}>Nova modalidade</button></div>
      <div className="segmented-control" role="tablist" aria-label="Seções de configuração"><button role="tab" aria-selected={activeTab === "rules"} className={activeTab === "rules" ? "is-active" : ""} onClick={() => setActiveTab("rules")}>Regras de venda</button><button role="tab" aria-selected={activeTab === "groups"} className={activeTab === "groups" ? "is-active" : ""} onClick={() => setActiveTab("groups")}>Grupos de seleção</button></div>
      {activeTab === "rules" ? <div className="form-grid">
        <label className="field">Nome da modalidade<input value={config.name} onChange={(event) => update("name", event.target.value)} /></label><p className="field-hint field--wide">Permita que o cliente escolha quanto deseja pagar, em vez de selecionar um tamanho convencional.</p>
        <label className="field">Preço por kg (R$)<input inputMode="decimal" value={pricePerKgInput} onChange={(event) => setPricePerKgInput(event.target.value)} onBlur={() => { if (pricePerKgInput.trim()) setPricePerKgInput(numberInput(parseReais(pricePerKgInput) / 100)); }} /><small className="field-hint">Digite livremente; o valor é validado ao salvar.</small></label><label className="field">Mínimo por recipiente (R$)<input inputMode="decimal" value={minimumInput} onChange={(event) => setMinimumInput(event.target.value)} onBlur={() => { if (minimumInput.trim()) setMinimumInput(moneyInput(parseReais(minimumInput))); }} /></label>
        <label className="field"><span>Máximo por recipiente</span><output className="field-output">{formatCents(config.custom_max_cents)}</output><small className="field-hint">Derivado do maior tamanho convencional disponível.</small></label>
        <label className="field">Preço do adicional (R$)<input inputMode="decimal" value={extraPriceInput} onChange={(event) => setExtraPriceInput(event.target.value)} onBlur={() => { if (extraPriceInput.trim()) setExtraPriceInput(moneyInput(parseReais(extraPriceInput))); }} /></label>
        <label className="field">Modo das faixas<select value={config.tier_mode} onChange={(event) => update("tier_mode", event.target.value as Config["tier_mode"])}><option value="automatic">Automático por tamanho</option><option value="manual">Manual</option></select></label><label className="field field--wide">Orientação ao cliente<textarea value={config.guidance_text ?? ""} onChange={(event) => update("guidance_text", event.target.value)} rows={3} /></label>
        <label className="check-field"><input type="checkbox" checked={config.enabled} onChange={(event) => update("enabled", event.target.checked)} /> Permitir esta modalidade personalizada</label><label className="check-field"><input type="checkbox" checked={config.show_weight_estimate} onChange={(event) => update("show_weight_estimate", event.target.checked)} /> Exibir peso aproximado</label>
      </div> : <div className="stack">{groups.map((group, index) => { const origin = groupOrigin(group.name, config.product_group); const eligible = optionProducts.filter((product) => origin.types.includes(product.type)); return <article className="admin-card" key={`${group.name}-${index}`}><div className="form-grid"><label className="field">Nome do grupo<input value={group.name} onChange={(event) => setGroups((current) => current.map((item, i) => i === index ? { ...item, name: event.target.value } : item))} /></label><label className="field">Descrição simples<input value={group.description} onChange={(event) => setGroups((current) => current.map((item, i) => i === index ? { ...item, description: event.target.value } : item))} /></label><div className="field"><span>Origem das opções</span><output className="field-output">{origin.label} · {eligible.length} disponíveis</output></div><label className="field">Mínimo de escolhas<input type="number" min={0} value={group.min_choices} onChange={(event) => setGroups((current) => current.map((item, i) => i === index ? { ...item, min_choices: Number(event.target.value) } : item))} /></label><label className="field">Máximo de escolhas<input type="number" min={1} value={group.max_choices} onChange={(event) => setGroups((current) => current.map((item, i) => i === index ? { ...item, max_choices: Number(event.target.value) } : item))} /></label><label className="field field--wide">Produtos restritos (opcional)<select multiple value={group.option_ids} onChange={(event) => setGroups((current) => current.map((item, i) => i === index ? { ...item, option_ids: Array.from(event.target.selectedOptions, (option) => option.value) } : item))}>{eligible.map((product) => <option key={product.id} value={product.id}>{product.name}</option>)}</select><small className="field-hint">No modo automático, novos produtos elegíveis entram sozinhos; selecione aqui somente se quiser restringir.</small></label></div><button type="button" className="button button--danger" onClick={() => setGroups((current) => current.filter((_, i) => i !== index))}>Remover grupo</button></article>; })}<button type="button" className="button button--secondary" onClick={() => setGroups((current) => [...current, { name: "Novo grupo", description: "", required: false, min_choices: 0, max_choices: 1, allow_repeat: false, extra_price_cents: 0, enabled: true, sort_order: current.length, option_ids: [] }])}>Adicionar grupo</button></div>}
      <section className="admin-card commercial-simulator" aria-label="Simulador comercial"><div><h2>Simulador rápido</h2><p className="field-hint">Use as regras carregadas para conferir um valor antes de salvar.</p></div><div className="form-grid"><label className="field">Valor-base (R$)<input inputMode="decimal" value={simulation} onChange={(event) => setSimulation(event.target.value)} /></label><div className="simulation-result"><span>Peso aproximado</span><strong>{simulationWeight > 0 ? `${simulationWeight} g` : "—"}</strong></div><div className="simulation-result"><span>Adicionais incluídos</span><strong>{simulationTier?.included_extras ?? "—"}</strong></div><div className="simulation-result"><span>Máximo permitido</span><strong>{maxLabel}</strong></div></div><p className="field-hint">{simulationNext ? `Próxima faixa: ${formatCents(simulationNext.thresholdCents)} (${simulationNext.includedExtras} adicionais).` : simulationCents > 0 && config.custom_max_cents !== null && simulationCents > config.custom_max_cents ? "Valor acima do máximo permitido." : "Nenhuma faixa seguinte configurada."}</p></section>
      <details className="advanced-panel" open={advancedOpen} onToggle={(event) => setAdvancedOpen(event.currentTarget.open)}><summary>Faixas e vínculos avançados</summary><p className="field-hint">A primeira faixa começa no mínimo configurado; os tamanhos seguintes definem os próximos limites.</p>{tiers.map((tier, index) => <div className="tier-row" key={`${tier.linked_product_id ?? "manual"}-${index}`}><label className="field">Limite (R$)<input inputMode="decimal" value={tier.threshold_input ?? formatCents(tier.threshold_cents)} onChange={(event) => setTiers((current) => current.map((item, i) => i === index ? { ...item, threshold_input: event.target.value, threshold_cents: parseReais(event.target.value) } : item))} /></label><label className="field">Adicionais incluídos<input inputMode="numeric" value={tier.included_input ?? String(tier.included_extras)} onChange={(event) => setTiers((current) => current.map((item, i) => i === index ? { ...item, included_input: event.target.value, included_extras: Number(event.target.value || 0) } : item))} /></label><label className="field">Tamanho vinculado<select value={tier.linked_product_id ?? ""} onChange={(event) => setTiers((current) => current.map((item, i) => i === index ? { ...item, linked_product_id: event.target.value || null } : item))}><option value="">Sem vínculo</option>{sizeProducts.map((product) => <option key={product.id} value={product.id}>{product.name}{product.size_ml ? ` (${product.size_ml}ml)` : ""}</option>)}</select></label><button type="button" className="button button--danger" onClick={() => setTiers((current) => current.filter((_, i) => i !== index))}>Remover</button></div>)}<button type="button" className="button button--secondary" onClick={() => setTiers((current) => [...current, { threshold_cents: config.custom_min_cents, included_extras: 0, linked_product_id: null, threshold_input: moneyInput(config.custom_min_cents), included_input: "0" }])}>Adicionar faixa</button></details>
      <footer className="form-actions"><button type="button" className="btn btn--primary" disabled={saving} onClick={() => void save()}>{saving ? "Salvando…" : "Salvar regras"}</button>{hasUnsavedChanges ? <button type="button" className="btn btn--ghost" disabled={saving} onClick={cancelChanges}>Cancelar</button> : null}{message ? <p role="status" className="field-hint">{message}</p> : null}</footer>
    </section>
  </main>;
}
