import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationPath = "supabase/migrations/20261224000000_product_categories.sql";

test("categorias são entidades por unidade com vínculo estável e RLS", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /create table if not exists public\.product_categories/);
  assert.match(sql, /alter table public\.products add column if not exists category_id uuid/);
  assert.match(sql, /unique index if not exists product_categories_store_name_key/);
  assert.match(sql, /alter table public\.product_categories enable row level security/);
  assert.match(sql, /product_categories_admin_insert/);
  assert.match(sql, /product_categories_admin_update/);
  assert.match(sql, /product_categories_admin_delete/);
  assert.match(sql, /on conflict \(store_id, \(lower\(btrim\(name\)\)\)\) do nothing/);
});

test("renomear e excluir categoria nunca apaga produtos e exige reclassificação", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /create or replace function public\.rename_product_category/);
  assert.match(sql, /update public\.products set category = normalized/);
  assert.match(sql, /create or replace function public\.delete_product_category/);
  assert.match(sql, /Categoria possui produtos vinculados/);
  assert.match(sql, /set category_id = p_reassign_to, category = target_name/);
  assert.doesNotMatch(sql, /delete from public\.products/);
});

test("administração de categorias é por loja e tem abas visíveis", async () => {
  const [actions, page] = await Promise.all([
    readFile("app/admin/actions.ts", "utf8"),
    readFile("app/admin/products/page.tsx", "utf8"),
  ]);
  for (const name of [
    "listProductCategoriesAction",
    "createProductCategoryAction",
    "renameProductCategoryAction",
    "deleteProductCategoryAction",
    "reorderProductCategoriesAction",
  ]) assert.match(actions, new RegExp(`export async function ${name}`));
  assert.match(actions, /requireStoreAdmin\(slug\)/);
  assert.match(page, /Produtos/);
  assert.match(page, /Categorias/);
  assert.match(page, /Nova categoria/);
  assert.match(page, /product_count/);
  assert.match(page, /reassignCategoryId/);
  assert.doesNotMatch(page, /<option value="toppings">/);
});

test("mensagem e rota de tracking não expõem objetos serializados", async () => {
  const [cart, tracking] = await Promise.all([
    readFile("lib/cart.ts", "utf8"),
    readFile("app/p/[token]/page.tsx", "utf8"),
  ]);
  assert.match(cart, /displayLabels\(it\.extrasLabels\)/);
  assert.doesNotMatch(cart, /extrasLabels\)\.join/);
  assert.match(tracking, /get_order_by_public_token/);
});

test("tracking resolve a unidade pelo pedido e não pelo segmento p", async () => {
  const tracking = await readFile("app/p/[token]/page.tsx", "utf8");
  const storeClient = await readFile("lib/store-client.ts", "utf8");
  assert.match(tracking, /get_order_by_public_token/);
  assert.match(tracking, /contextStoreSlug=\{order\?\.store_slug\}/);
  assert.match(tracking, /contextStoreName=\{order \? storeName : undefined\}/);
  assert.match(tracking, /const menuHref = order \? storePath\(order\.store_slug, "\/menu"\) : "\/"/);
  assert.match(storeClient, /"p"/);
  assert.doesNotMatch(tracking, /order\?\.store_slug \|\| "sertao"/);
});
