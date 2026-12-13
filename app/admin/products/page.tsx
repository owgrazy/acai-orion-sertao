"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { usePathname } from "next/navigation";
import ToggleSwitch from "@/components/ui/ToggleSwitch";
import { ConfirmDialog } from "@/components/ui/Toast";
import { supabase } from "@/lib/supabaseClient";
import { ui } from "@/lib/ui";
import { getStoreSlugFromPathname } from "@/lib/store-client";
import {
  createProductAction,
  createProductCategoryAction,
  deleteProductCategoryAction,
  deleteProductAction,
  listProductCategoriesAction,
  renameProductCategoryAction,
  reorderProductCategoriesAction,
  updateProductAction,
} from "../actions";

type ProductType =
  | "size"
  | "acai_type"
  | "sorvete_flavor"
  | "milkshake"
  | "extra"
  | "bebida"
  | "outro"
  | "combo";

type Product = {
  id: string;
  type: ProductType;
  name: string;
  description: string | null;
  category: string | null;
  category_id: string | null;
  price: number | null;
  size_ml: number | null;
  extras_limit: number | null;
  image_url: string | null;
  is_available: boolean;
  sort_order: number;
};

type ProductUpdate = Partial<
  Pick<
    Product,
    | "name"
    | "description"
    | "category"
    | "category_id"
    | "price"
    | "size_ml"
    | "extras_limit"
    | "is_available"
    | "sort_order"
  >
>;

function toNum(v: string) {
  const n = Number(String(v).replace(",", "."));
  return isFinite(n) ? n : null;
}
export default function AdminProductsPage() {
  const storeSlug = getStoreSlugFromPathname(usePathname());
  const [loading, setLoading] = useState(true);
  const [err, setErr] = useState("");
  const [products, setProducts] = useState<Product[]>([]);
  const [categories, setCategories] = useState<Array<{ id: string; name: string; sort_order: number; product_count: number }>>([]);
  const [activeTab, setActiveTab] = useState<"products" | "categories">("products");
  const [categoryName, setCategoryName] = useState("");
  const [categoryOrder, setCategoryOrder] = useState("0");
  const [editingCategoryId, setEditingCategoryId] = useState<string | null>(null);
  const [editingCategoryName, setEditingCategoryName] = useState("");
  const [deleteCategoryId, setDeleteCategoryId] = useState<string | null>(null);
  const [reassignCategoryId, setReassignCategoryId] = useState("");

  const [openSection, setOpenSection] = useState<string>("");
  const [showForm, setShowForm] = useState(false);
  const [search, setSearch] = useState("");
  const [availabilityFilter, setAvailabilityFilter] = useState<"all" | "available" | "hidden">("all");
  const [pendingDeleteId, setPendingDeleteId] = useState<string | null>(null);

  const [type, setType] = useState<ProductType>("size");
  const [name, setName] = useState("");
  const [description, setDescription] = useState("");
  const [category, setCategory] = useState("");
  const [price, setPrice] = useState("");
  const [sizeMl, setSizeMl] = useState("");
  const [extrasLimit, setExtrasLimit] = useState("");
  const [sortOrder, setSortOrder] = useState("0");

  const canSave = useMemo(() => name.trim().length >= 2, [name]);

  const isPriceAndSizeType =
    type === "size" ||
    type === "milkshake" ||
    type === "bebida" ||
    type === "outro" ||
    type === "combo";

  const load = useCallback(async () => {
    setLoading(true);
    setErr("");

    const { data: store } = await supabase.from("stores").select("id").eq("slug", storeSlug).single();
    const { data, error } = await supabase
      .from("products")
      .select("*")
      .eq("store_id", store?.id ?? "")
      .order("type", { ascending: true })
      .order("sort_order", { ascending: true })
      .order("name", { ascending: true });

    setLoading(false);

    if (error) {
      setErr(error.message);
      return;
    }

    setProducts((data || []) as Product[]);
    const categoryResult = await listProductCategoriesAction(storeSlug);
    if (categoryResult.ok) setCategories(categoryResult.categories);
    else setErr(categoryResult.error);
  }, [storeSlug]);

  useEffect(() => {
    const timer = window.setTimeout(() => { void load(); }, 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  const filteredProducts = products.filter((product) => {
    const query = search.trim().toLowerCase();
    const matchesSearch = !query || `${product.name} ${product.description ?? ""} ${product.category ?? ""}`.toLowerCase().includes(query);
    const matchesAvailability = availabilityFilter === "all" || (availabilityFilter === "available" ? product.is_available : !product.is_available);
    return matchesSearch && matchesAvailability;
  });
  const sizes = filteredProducts.filter((p) => p.type === "size");
  const acaiTypes = filteredProducts.filter((p) => p.type === "acai_type");
  const sorveteFlavors = filteredProducts.filter((p) => p.type === "sorvete_flavor");
  const milkshakes = filteredProducts.filter((p) => p.type === "milkshake");
  const bebidas = filteredProducts.filter((p) => p.type === "bebida");
  const outros = filteredProducts.filter((p) => p.type === "outro");
  const combos = filteredProducts.filter((p) => p.type === "combo");
  const extras = filteredProducts.filter((p) => p.type === "extra");

  async function addProduct() {
    if (!canSave) return;

    const priceNum = toNum(price);
    const sizeNum = toNum(sizeMl);
    const limitNum = toNum(extrasLimit);
    const sortNum = toNum(sortOrder);

    const payload = {
      type,
      name: name.trim(),
      description: description.trim() || null,
      category: type === "extra" ? (categories.find((item) => item.id === category)?.name ?? null) : null,
      category_id: type === "extra" ? (category || null) : null,
      price: isPriceAndSizeType ? (priceNum ?? 0) : null,
      size_ml: isPriceAndSizeType ? (sizeNum ?? null) : null,
      extras_limit: type === "size" ? (limitNum ?? 0) : null,
      sort_order: sortNum ?? 0,
      is_available: true,
    };

    const result = await createProductAction(payload, storeSlug);
    if (!result.ok) {
      setErr(result.error);
      return;
    }

    resetForm();
    setShowForm(false);
    load();
  }

  function resetForm() {
    setName("");
    setDescription("");
    setCategory("");
    setPrice("");
    setSizeMl("");
    setExtrasLimit("");
    setSortOrder("0");
  }

  function openForType(nextType: ProductType, sectionKey: string) {
    setType(nextType);
    setOpenSection(sectionKey);
    resetForm();
  }

  async function updateProduct(id: string, patch: ProductUpdate) {
    const result = await updateProductAction(id, patch, storeSlug);
    if (!result.ok) {
      setErr(result.error);
      return;
    }
    load();
  }

  async function deleteProduct(id: string) {
    const result = await deleteProductAction(id, storeSlug);
    if (!result.ok) {
      setErr(result.error);
      return;
    }
    load();
  }

  async function addCategory() {
    const result = await createProductCategoryAction({ name: categoryName, sort_order: toNum(categoryOrder) ?? 0 }, storeSlug);
    if (!result.ok) { setErr(result.error); return; }
    setCategoryName("");
    setCategoryOrder("0");
    await load();
  }

  async function saveCategoryName(id: string) {
    const result = await renameProductCategoryAction(id, editingCategoryName, storeSlug);
    if (!result.ok) { setErr(result.error); return; }
    setEditingCategoryId(null);
    await load();
  }

  async function removeCategory() {
    if (!deleteCategoryId) return;
    const result = await deleteProductCategoryAction(deleteCategoryId, reassignCategoryId || null, storeSlug);
    if (!result.ok) { setErr(result.error); return; }
    setDeleteCategoryId(null);
    setReassignCategoryId("");
    await load();
  }

  async function moveCategory(id: string, direction: -1 | 1) {
    const index = categories.findIndex((item) => item.id === id);
    const next = index + direction;
    if (index < 0 || next < 0 || next >= categories.length) return;
    const ids = categories.map((item) => item.id);
    [ids[index], ids[next]] = [ids[next], ids[index]];
    const result = await reorderProductCategoriesAction(ids, storeSlug);
    if (!result.ok) { setErr(result.error); return; }
    await load();
  }

  async function uploadImage(prod: Product, file: File) {
    setErr("");

    const formData = new FormData();
    formData.set("productId", prod.id);
      formData.set("storeSlug", storeSlug);
    formData.set("file", file);

    try {
      const response = await fetch("/api/admin/product-images", {
        method: "POST",
        body: formData,
      });
      const result = (await response.json()) as { ok: boolean; error?: string };

      if (!response.ok || !result.ok) {
        setErr(result.error || "Não foi possível enviar a imagem.");
        return;
      }

      load();
    } catch {
      setErr("Não foi possível enviar a imagem.");
    }
  }

  return (
    <>
      <ConfirmDialog open={Boolean(pendingDeleteId)} title="Apagar produto" message="Essa ação remove o produto do catálogo. Prefira desativá-lo quando possível." confirmLabel="Apagar" destructive onConfirm={() => { if (pendingDeleteId) void deleteProduct(pendingDeleteId); setPendingDeleteId(null); }} onCancel={() => setPendingDeleteId(null)} />
      <main style={ui.appBg}>
        <section style={ui.page}>
          <header style={{ display: "flex", justifyContent: "space-between", alignItems: "center", gap: 12 }}>
            <div><h1 style={ui.title}>Catálogo de produtos</h1><p style={ui.subtitle}>{loading ? "Carregando catálogo…" : `${products.length} produtos nesta unidade`}</p></div>
            <div style={{ display: "flex", gap: 10 }}>
              <button onClick={() => setShowForm((value) => !value)} style={ui.buttonPrimary}>{showForm ? "Fechar cadastro" : "Novo produto"}</button>
              <Link href={`/admin/${storeSlug}`} style={{ textDecoration: "underline", fontSize: 14, color: "var(--primary)" }}>
                Voltar
              </Link>
              <Link href={storeSlug === "sertao" ? "/menu" : `/${storeSlug}/menu`} style={{ textDecoration: "underline", fontSize: 14, color: "var(--primary)" }}>
                Ver cardápio
              </Link>
            </div>
          </header>

          {err ? <p style={{ color: "var(--danger)", marginTop: 10 }}>Erro: {err}</p> : null}

          <section style={ui.section}>
            <div role="tablist" aria-label="Gestão do catálogo" style={{ display: "flex", gap: 8, marginBottom: 14 }}>
              <button type="button" role="tab" aria-selected={activeTab === "products"} onClick={() => setActiveTab("products")} style={sectionButton(activeTab === "products")}>Produtos</button>
              <button type="button" role="tab" aria-selected={activeTab === "categories"} onClick={() => setActiveTab("categories")} style={sectionButton(activeTab === "categories")}>Categorias</button>
            </div>
          </section>

          {activeTab === "categories" ? <CategoryManager
            categories={categories}
            products={products}
            name={categoryName}
            order={categoryOrder}
            onNameChange={setCategoryName}
            onOrderChange={setCategoryOrder}
            onCreate={addCategory}
            editingId={editingCategoryId}
            editingName={editingCategoryName}
            onEdit={(item) => { setEditingCategoryId(item.id); setEditingCategoryName(item.name); }}
            onEditingNameChange={setEditingCategoryName}
            onSaveEdit={saveCategoryName}
            onCancelEdit={() => setEditingCategoryId(null)}
            deleteId={deleteCategoryId}
            reassignId={reassignCategoryId}
            onDeleteRequest={(id) => { setDeleteCategoryId(id); setReassignCategoryId(""); }}
            onReassignChange={setReassignCategoryId}
            onDeleteConfirm={removeCategory}
            onDeleteCancel={() => setDeleteCategoryId(null)}
            onMove={moveCategory}
          /> : null}

          <section style={{ ...ui.section, display: activeTab === "products" ? "block" : "none" }}>
            <div className="admin-toolbar"><input aria-label="Pesquisar produtos" value={search} onChange={(event) => setSearch(event.target.value)} placeholder="Pesquisar por nome, categoria ou descrição" style={ui.input} /><select aria-label="Filtrar disponibilidade" value={availabilityFilter} onChange={(event) => setAvailabilityFilter(event.target.value as typeof availabilityFilter)} style={ui.input}><option value="all">Todos</option><option value="available">Disponíveis</option><option value="hidden">Indisponíveis</option></select></div>

          {showForm ? <section style={ui.section}>
            <b style={{ color: "var(--text)" }}>Cadastro rápido</b>

            <div style={{ display: "flex", gap: 8, flexWrap: "wrap", marginTop: 12 }}>
              <button onClick={() => openForType("size", "sizes")} style={sectionButton(type === "size")}>
                Tamanhos
              </button>
              <button onClick={() => openForType("acai_type", "acai")} style={sectionButton(type === "acai_type")}>
                Tipos de Açaí
              </button>
              <button
                onClick={() => openForType("sorvete_flavor", "sorvete")}
                style={sectionButton(type === "sorvete_flavor")}
              >
                Sabores de Sorvete
              </button>
              <button onClick={() => openForType("milkshake", "milkshake")} style={sectionButton(type === "milkshake")}>
                Milkshakes
              </button>
              <button onClick={() => openForType("bebida", "bebidas")} style={sectionButton(type === "bebida")}>
                Bebidas
              </button>
              <button onClick={() => openForType("outro", "outros")} style={sectionButton(type === "outro")}>
                Outros produtos
              </button>
              <button onClick={() => openForType("combo", "combos")} style={sectionButton(type === "combo")}>
                Combos
              </button>
              <button onClick={() => openForType("extra", "extras")} style={sectionButton(type === "extra")}>
                Adicionais
              </button>
            </div>

            <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 10, marginTop: 14 }}>
              <label style={{ display: "grid", gap: 6 }}>
                <span className="field-label">Nome</span>
                <input value={name} onChange={(e) => setName(e.target.value)} style={ui.input} />
              </label>

              {type === "extra" ? (
                <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Categoria do adicional</span>
                  <select value={category} onChange={(e) => setCategory(e.target.value)} style={ui.input}>
                    <option value="">Selecione</option>
                    {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
                  </select>
                  <button type="button" onClick={() => setActiveTab("categories")} style={{ ...ui.buttonGhost, justifySelf: "start" }}>Nova categoria</button>
                </label>
              ) : (
                <div />
              )}

              <label style={{ display: "grid", gap: 6, gridColumn: "1 / -1" }}>
                <span className="field-label">Descrição (opcional)</span>
                <textarea
                  value={description}
                  onChange={(e) => setDescription(e.target.value)}
                  rows={3}
                  placeholder="Ex.: 2 açaís 400ml + 2 brownies"
                  style={{ ...ui.input, resize: "vertical", minHeight: 96 }}
                />
              </label>

              {isPriceAndSizeType ? (
                <>
                  <label style={{ display: "grid", gap: 6 }}>
                    <span className="field-label">Tamanho em ml (opcional)</span>
                    <input value={sizeMl} onChange={(e) => setSizeMl(e.target.value)} style={ui.input} />
                  </label>

                  <label style={{ display: "grid", gap: 6 }}>
                    <span className="field-label">Preço (R$)</span>
                    <input value={price} onChange={(e) => setPrice(e.target.value)} style={ui.input} />
                  </label>
                </>
              ) : null}

              {type === "size" ? (
                <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Limite de adicionais</span>
                  <input value={extrasLimit} onChange={(e) => setExtrasLimit(e.target.value)} style={ui.input} />
                </label>
              ) : null}

              <label style={{ display: "grid", gap: 6 }}>
                <span className="field-label">Ordem de exibição</span>
                <input value={sortOrder} onChange={(e) => setSortOrder(e.target.value)} style={ui.input} />
              </label>
            </div>

            <div style={{ display: "flex", gap: 10, marginTop: 14 }}>
              <button onClick={addProduct} disabled={!canSave} style={{ ...ui.buttonPrimary, opacity: canSave ? 1 : 0.6 }}>
                Salvar item
              </button>
              <button onClick={resetForm} style={ui.buttonSecondary}>
                Limpar
              </button>
            </div>
          </section> : null}

          <Accordion title="Tamanhos de Açaí e Sorvete" isOpen={openSection === "sizes"} onToggle={() => setOpenSection(openSection === "sizes" ? "" : "sizes")}>
            <ProductList items={sizes} categories={categories} emptyText="Nenhum tamanho cadastrado." uploadImage={uploadImage} updateProduct={updateProduct} onRequestDelete={(id) => setPendingDeleteId(id)} type="size" />
          </Accordion>

          <Accordion title="Tipos de Açaí" isOpen={openSection === "acai"} onToggle={() => setOpenSection(openSection === "acai" ? "" : "acai")}>
            <ProductList items={acaiTypes} categories={categories} emptyText="Nenhum tipo de açaí cadastrado." uploadImage={uploadImage} updateProduct={updateProduct} onRequestDelete={(id) => setPendingDeleteId(id)} type="acai_type" />
          </Accordion>

          <Accordion title="Sabores de Sorvete" isOpen={openSection === "sorvete"} onToggle={() => setOpenSection(openSection === "sorvete" ? "" : "sorvete")}>
            <ProductList items={sorveteFlavors} categories={categories} emptyText="Nenhum sabor de sorvete cadastrado." uploadImage={uploadImage} updateProduct={updateProduct} onRequestDelete={(id) => setPendingDeleteId(id)} type="sorvete_flavor" />
          </Accordion>

          <Accordion title="Milkshakes" isOpen={openSection === "milkshake"} onToggle={() => setOpenSection(openSection === "milkshake" ? "" : "milkshake")}>
            <ProductList items={milkshakes} categories={categories} emptyText="Nenhum milkshake cadastrado." uploadImage={uploadImage} updateProduct={updateProduct} onRequestDelete={(id) => setPendingDeleteId(id)} type="milkshake" />
          </Accordion>

          <Accordion title="Bebidas" isOpen={openSection === "bebidas"} onToggle={() => setOpenSection(openSection === "bebidas" ? "" : "bebidas")}>
            <ProductList items={bebidas} categories={categories} emptyText="Nenhuma bebida cadastrada." uploadImage={uploadImage} updateProduct={updateProduct} onRequestDelete={(id) => setPendingDeleteId(id)} type="bebida" />
          </Accordion>

          <Accordion title="Outros produtos" isOpen={openSection === "outros"} onToggle={() => setOpenSection(openSection === "outros" ? "" : "outros")}>
            <ProductList items={outros} categories={categories} emptyText="Nenhum outro produto cadastrado." uploadImage={uploadImage} updateProduct={updateProduct} onRequestDelete={(id) => setPendingDeleteId(id)} type="outro" />
          </Accordion>

          <Accordion title="Combos" isOpen={openSection === "combos"} onToggle={() => setOpenSection(openSection === "combos" ? "" : "combos")}>
            <ProductList items={combos} categories={categories} emptyText="Nenhum combo cadastrado." uploadImage={uploadImage} updateProduct={updateProduct} onRequestDelete={(id) => setPendingDeleteId(id)} type="combo" />
          </Accordion>

          <Accordion title="Adicionais" isOpen={openSection === "extras"} onToggle={() => setOpenSection(openSection === "extras" ? "" : "extras")}>
            <ProductList items={extras} categories={categories} emptyText="Nenhum adicional cadastrado." uploadImage={uploadImage} updateProduct={updateProduct} onRequestDelete={(id) => setPendingDeleteId(id)} type="extra" />
          </Accordion>
        </section>
        </section>
      </main>
    </>
  );
}
function sectionButton(active: boolean): React.CSSProperties {
  return active
    ? { ...ui.buttonPrimary, padding: "10px 12px" }
    : { ...ui.buttonSecondary, padding: "10px 12px" };
}

function Accordion({
  title,
  isOpen,
  onToggle,
  children,
}: {
  title: string;
  isOpen: boolean;
  onToggle: () => void;
  children: React.ReactNode;
}) {
  return (
    <section style={{ ...ui.section, marginTop: 14 }}>
      <button
        onClick={onToggle}
        style={{
          width: "100%",
          display: "flex",
          justifyContent: "space-between",
          alignItems: "center",
          background: "transparent",
          border: "none",
          color: "var(--text)",
          fontSize: 18,
          fontWeight: 800,
          cursor: "pointer",
          padding: 0,
        }}
      >
        <span>{title}</span>
        <span style={{ fontSize: 20 }}>{isOpen ? "−" : "+"}</span>
      </button>

      {isOpen ? <div style={{ marginTop: 14 }}>{children}</div> : null}
    </section>
  );
}

function ProductList({
  items,
  categories,
  emptyText,
  uploadImage,
  updateProduct,
  onRequestDelete,
  type,
}: {
  items: Product[];
  categories: Array<{ id: string; name: string; sort_order: number; product_count: number }>;
  emptyText: string;
  uploadImage: (prod: Product, file: File) => Promise<void>;
  updateProduct: (id: string, patch: ProductUpdate) => Promise<void>;
  onRequestDelete: (id: string) => void;
  type: ProductType;
}) {
  if (!items.length) {
    return <p className="empty-state">{emptyText}</p>;
  }

  return (
    <div style={{ display: "grid", gap: 10 }}>
      {items.map((p) => (
        <ProductCard
          key={p.id}
          product={p}
          categories={categories}
          uploadImage={uploadImage}
          updateProduct={updateProduct}
          onRequestDelete={onRequestDelete}
          type={type}
        />
      ))}
    </div>
  );
}

function ProductCard({
  product: p,
  categories,
  uploadImage,
  updateProduct,
  onRequestDelete,
  type,
}: {
  product: Product;
  categories: Array<{ id: string; name: string; sort_order: number; product_count: number }>;
  uploadImage: (prod: Product, file: File) => Promise<void>;
  updateProduct: (id: string, patch: ProductUpdate) => Promise<void>;
  onRequestDelete: (id: string) => void;
  type: ProductType;
}) {
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const [fileLabel, setFileLabel] = useState("Nenhum arquivo selecionado");
  const [editing, setEditing] = useState(false);

  return (
    <div style={ui.card}>
      <div style={{ display: "flex", justifyContent: "space-between", gap: 10, flexWrap: "wrap" }}>
        <div>
          <b style={{ color: "var(--text)" }}>{p.name}</b>

          <div style={{ color: "var(--text-secondary)", fontSize: 13, marginTop: 6 }}>
            {type === "size" || type === "milkshake" || type === "bebida" || type === "outro" || type === "combo" ? (
              <>
                {p.size_ml ? `${p.size_ml}ml • ` : ""}
                {Number(p.price ?? 0).toLocaleString("pt-BR", { style: "currency", currency: "BRL" })}
                {type === "size" ? ` • limite ${p.extras_limit ?? 0}` : ""}
              </>
            ) : type === "extra" ? (
              <>Categoria: {p.category || "-"}</>
            ) : (
              <>Ordem de exibição: {p.sort_order ?? 0}</>
            )}
          </div>

          {p.description ? (
            <div
              style={{
                color: "var(--text-secondary)",
                fontSize: 13,
                marginTop: 8,
                maxWidth: 520,
                lineHeight: 1.45,
                whiteSpace: "pre-wrap",
              }}
            >
              {p.description}
            </div>
          ) : null}
        </div>

        <div style={{ display: "flex", gap: 8, alignItems: "center", flexWrap: "wrap" }}>
          <ToggleSwitch
            checked={p.is_available}
            onChange={() => updateProduct(p.id, { is_available: !p.is_available })}
          />

          <button type="button" onClick={() => setEditing((value) => !value)} className="btn btn--secondary">
            {editing ? "Fechar edição" : "Editar"}
          </button>

          <button type="button" onClick={() => onRequestDelete(p.id)} style={ui.buttonGhost}>
            Apagar
          </button>
        </div>
      </div>

      {editing ? (
        <div
        style={{
          display: "grid",
          gridTemplateColumns: "120px 1fr",
          gap: 16,
          marginTop: 14,
          alignItems: "start",
        }}
      >
        <div>
          <div
            style={{
              width: 120,
              height: 120,
              border: "1px solid rgba(255,255,255,0.12)",
              borderRadius: 14,
              overflow: "hidden",
              background: "rgba(255,255,255,0.04)",
            }}
          >
            {p.image_url ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={p.image_url} alt={p.name} style={{ width: "100%", height: "100%", objectFit: "cover" }} />
            ) : (
              <div style={{ width: "100%", height: "100%", display: "grid", placeItems: "center", color: "var(--text-secondary)" }}>
                sem foto
              </div>
            )}
          </div>

          <div style={{ marginTop: 10 }}>
                <div style={{ color: "var(--text)", fontSize: 14, marginBottom: 6 }}>Foto</div>

            <input
              ref={fileInputRef}
              type="file"
              accept="image/*"
              style={{ display: "none" }}
              onChange={(e) => {
                const f = e.target.files?.[0];
                if (f) {
                  setFileLabel(f.name);
                  uploadImage(p, f);
                } else {
                  setFileLabel("Nenhum arquivo selecionado");
                }
              }}
            />

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              style={{ ...ui.buttonSecondary, width: "100%" }}
            >
              Selecionar imagem
            </button>

            <div
              style={{
                marginTop: 6,
                fontSize: 12,
                color: "var(--text-secondary)",
                lineHeight: 1.35,
                wordBreak: "break-word",
              }}
            >
              {fileLabel}
            </div>
          </div>
        </div>

        <div style={{ display: "grid", gap: 10 }}>
          <label style={{ display: "grid", gap: 6 }}>
            <span className="field-label">Nome</span>
            <input
              defaultValue={p.name}
              onBlur={(e) => updateProduct(p.id, { name: e.target.value })}
              style={ui.input}
            />
          </label>

          <label style={{ display: "grid", gap: 6 }}>
            <span className="field-label">Descrição</span>
            <textarea
              defaultValue={p.description || ""}
              onBlur={(e) => updateProduct(p.id, { description: e.target.value || null })}
              rows={3}
              style={{ ...ui.input, resize: "vertical", minHeight: 96 }}
            />
          </label>

          <label style={{ display: "grid", gap: 6 }}>
            <span className="field-label">Ordem de exibição</span>
            <input
              defaultValue={String(p.sort_order ?? 0)}
              onBlur={(e) => {
                const v = toNum(e.target.value);
                updateProduct(p.id, { sort_order: Math.round(v ?? 0) });
              }}
              style={ui.input}
            />
          </label>

          {(p.type === "size" || p.type === "milkshake" || p.type === "bebida" || p.type === "outro" || p.type === "combo") ? (
            <div
              style={{
                display: "grid",
                gridTemplateColumns: p.type === "size" ? "1fr 1fr 1fr" : "1fr 1fr",
                gap: 10,
              }}
            >
              <label style={{ display: "grid", gap: 6 }}>
                <span className="field-label">ml</span>
                <input
                  defaultValue={String(p.size_ml ?? "")}
                  onBlur={(e) => {
                    const v = toNum(e.target.value);
                    updateProduct(p.id, { size_ml: v == null ? null : Math.round(v) });
                  }}
                  style={ui.input}
                />
              </label>

              <label style={{ display: "grid", gap: 6 }}>
                <span className="field-label">Preço</span>
                <input
                  defaultValue={String(p.price ?? "")}
                  onBlur={(e) => {
                    const v = toNum(e.target.value);
                    updateProduct(p.id, { price: v == null ? null : v });
                  }}
                  style={ui.input}
                />
              </label>

              {p.type === "size" ? (
                <label style={{ display: "grid", gap: 6 }}>
                  <span className="field-label">Limite adicionais</span>
                  <input
                    defaultValue={String(p.extras_limit ?? 0)}
                    onBlur={(e) => {
                      const v = toNum(e.target.value);
                      updateProduct(p.id, { extras_limit: v == null ? 0 : Math.round(v) });
                    }}
                    style={ui.input}
                  />
                </label>
              ) : null}
            </div>
          ) : null}

          {p.type === "extra" ? (
            <label style={{ display: "grid", gap: 6 }}>
              <span className="field-label">Categoria</span>
              <select
                defaultValue={p.category_id || ""}
                onBlur={(e) => {
                  const categoryId = e.target.value || null;
                  const selected = categories.find((item) => item.id === categoryId);
                  updateProduct(p.id, { category_id: categoryId, category: selected?.name ?? null });
                }}
                style={ui.input}
              >
                <option value="">Selecione</option>
                {categories.map((item) => <option key={item.id} value={item.id}>{item.name}</option>)}
              </select>
            </label>
          ) : null}
          <p className="field-hint" style={{ marginTop: 10 }}>
            As alterações são salvas ao sair do campo.
          </p>
        </div>
        </div>
      ) : null}
    </div>
  );
}

function CategoryManager({
  categories,
  products,
  name,
  order,
  onNameChange,
  onOrderChange,
  onCreate,
  editingId,
  editingName,
  onEdit,
  onEditingNameChange,
  onSaveEdit,
  onCancelEdit,
  deleteId,
  reassignId,
  onDeleteRequest,
  onReassignChange,
  onDeleteConfirm,
  onDeleteCancel,
  onMove,
}: {
  categories: Array<{ id: string; name: string; sort_order: number; product_count: number }>;
  products: Product[];
  name: string;
  order: string;
  onNameChange: (value: string) => void;
  onOrderChange: (value: string) => void;
  onCreate: () => void;
  editingId: string | null;
  editingName: string;
  onEdit: (item: { id: string; name: string }) => void;
  onEditingNameChange: (value: string) => void;
  onSaveEdit: (id: string) => void;
  onCancelEdit: () => void;
  deleteId: string | null;
  reassignId: string;
  onDeleteRequest: (id: string) => void;
  onReassignChange: (value: string) => void;
  onDeleteConfirm: () => void;
  onDeleteCancel: () => void;
  onMove: (id: string, direction: -1 | 1) => void;
}) {
  const selectedForDelete = categories.find((item) => item.id === deleteId);
  return (
    <section style={{ ...ui.section, display: "grid", gap: 16 }}>
      <div>
        <h2 style={{ ...ui.title, margin: 0, fontSize: 22 }}>Categorias</h2>
        <p style={ui.subtitle}>Organize o cardápio por unidade. Categorias não alteram grupos comerciais de seleção.</p>
      </div>
      <div style={{ display: "grid", gridTemplateColumns: "1fr 140px auto", gap: 10, alignItems: "end" }}>
        <label style={{ display: "grid", gap: 6 }}><span className="field-label">Nova categoria</span><input value={name} onChange={(event) => onNameChange(event.target.value)} placeholder="Ex.: Cremes" style={ui.input} /></label>
        <label style={{ display: "grid", gap: 6 }}><span className="field-label">Ordem</span><input value={order} onChange={(event) => onOrderChange(event.target.value)} inputMode="numeric" style={ui.input} /></label>
        <button type="button" onClick={onCreate} style={ui.buttonPrimary}>Nova categoria</button>
      </div>
      {!categories.length ? <p className="empty-state">Nenhuma categoria cadastrada nesta unidade.</p> : (
        <div style={{ display: "grid", gap: 10 }}>
          {categories.map((item, index) => (
            <div key={item.id} style={{ ...ui.card, display: "grid", gap: 10 }}>
              {editingId === item.id ? (
                <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                  <input value={editingName} onChange={(event) => onEditingNameChange(event.target.value)} style={{ ...ui.input, flex: "1 1 240px" }} />
                  <button type="button" onClick={() => onSaveEdit(item.id)} style={ui.buttonPrimary}>Salvar nome</button>
                  <button type="button" onClick={onCancelEdit} style={ui.buttonSecondary}>Cancelar</button>
                </div>
              ) : (
                <div style={{ display: "flex", justifyContent: "space-between", gap: 12, alignItems: "center", flexWrap: "wrap" }}>
                  <div>
                    <b style={{ color: "var(--text)" }}>{item.name}</b>
                    <div style={{ color: "var(--text-secondary)", fontSize: 13 }}>{item.product_count} produto(s) • ordem {item.sort_order}</div>
                    <div style={{ color: "var(--text-secondary)", fontSize: 12, marginTop: 4 }}>{products.filter((product) => product.category_id === item.id).map((product) => product.name).join(", ") || "Nenhum produto vinculado"}</div>
                  </div>
                  <div style={{ display: "flex", gap: 8, flexWrap: "wrap" }}>
                    <button type="button" onClick={() => onMove(item.id, -1)} disabled={index === 0} style={ui.buttonGhost}>↑</button>
                    <button type="button" onClick={() => onMove(item.id, 1)} disabled={index === categories.length - 1} style={ui.buttonGhost}>↓</button>
                    <button type="button" onClick={() => onEdit(item)} style={ui.buttonSecondary}>Editar</button>
                    <button type="button" onClick={() => onDeleteRequest(item.id)} style={ui.buttonGhost}>Excluir</button>
                  </div>
                </div>
              )}
              {deleteId === item.id ? (
                <div style={{ borderTop: "1px solid var(--border)", paddingTop: 10, display: "grid", gap: 8 }}>
                  {selectedForDelete && selectedForDelete.product_count > 0 ? <>
                    <span className="field-hint">Esta categoria tem {selectedForDelete.product_count} produto(s). Escolha uma categoria de destino antes de excluir.</span>
                    <select value={reassignId} onChange={(event) => onReassignChange(event.target.value)} style={ui.input}>
                      <option value="">Selecione a categoria de destino</option>
                      {categories.filter((candidate) => candidate.id !== item.id).map((candidate) => <option key={candidate.id} value={candidate.id}>{candidate.name}</option>)}
                    </select>
                  </> : <span className="field-hint">A categoria está vazia e pode ser excluída com segurança.</span>}
                  <div style={{ display: "flex", gap: 8 }}><button type="button" onClick={onDeleteConfirm} disabled={Boolean(selectedForDelete && selectedForDelete.product_count > 0 && !reassignId)} style={ui.buttonPrimary}>Confirmar exclusão</button><button type="button" onClick={onDeleteCancel} style={ui.buttonSecondary}>Cancelar</button></div>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}
    </section>
  );
}
