import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

import { OrderValidationError, parseSafeOrderInput } from "../lib/orders/validation.ts";

const foundationPath = "supabase/migrations/20261211000000_multistore_foundation.sql";
const ordersPath = "supabase/migrations/20261211010000_order_stability_multistore.sql";

test("fundação cria unidade, memberships e vincula dados legados sem default silencioso", async () => {
  const sql = await readFile(foundationPath, "utf8");

  assert.match(sql, /create table if not exists public\.stores/i);
  assert.match(sql, /create table if not exists public\.store_memberships/i);
  assert.match(sql, /values \('sertao', 'Sertão', 'America\/Fortaleza', true\)/i);
  for (const table of ["products", "delivery_areas", "store_settings", "orders"]) {
    assert.match(sql, new RegExp(`alter table public\\.${table} add column if not exists store_id uuid`, "i"));
    assert.match(sql, new RegExp(`update public\\.${table}[\\s\\S]*where store_id is null`, "i"));
  }
  assert.doesNotMatch(sql, /add column if not exists store_id uuid default/i);
  assert.match(sql, /create or replace function public\.is_global_admin\(\)/i);
  assert.match(sql, /create or replace function public\.is_admin_for_store\(p_store_id uuid\)/i);
  assert.match(sql, /set search_path = ''/i);
});

test("policies e RPCs filtram por unidade e impedem memberships por clientes", async () => {
  const sql = await readFile(foundationPath, "utf8");

  assert.match(sql, /memberships_global_admin_write[\s\S]*is_global_admin/i);
  assert.match(sql, /get_store_catalog\(p_slug text\)/i);
  assert.match(sql, /get_store_delivery_areas\(p_slug text\)/i);
  assert.match(sql, /get_store_settings_public\(p_slug text\)/i);
  assert.match(sql, /products_admin_store[\s\S]*is_admin_for_store\(store_id\)/i);
  assert.match(sql, /delivery_areas_admin_store[\s\S]*is_admin_for_store\(store_id\)/i);
  assert.match(sql, /store_settings_admin_store[\s\S]*is_admin_for_store\(store_id\)/i);
  assert.match(sql, /product_images_store_insert[\s\S]*storage_store_id\(name\)/i);
  assert.match(sql, /revoke all on function public\.is_admin_for_store\(uuid\) from public, anon/i);
  assert.match(sql, /grant execute on function public\.legacy_store_id\(\) to anon, authenticated/i);
});

test("RPC de pedido valida loja, horário, idempotência e pertencimento do catálogo", async () => {
  const sql = await readFile(ordersPath, "utf8");

  assert.match(sql, /add column if not exists idempotency_key text/i);
  assert.match(sql, /orders_store_idempotency_key_uq/i);
  assert.match(sql, /idempotency key reused with different payload/i);
  assert.match(sql, /p\.store_id = p_store_id/i);
  assert.match(sql, /a\.store_id = p_store_id/i);
  assert.match(sql, /pg_catalog\.timezone\(v_store_timezone, pg_catalog\.now\(\)\)/i);
  assert.match(sql, /alter function public\.set_order_code\(\) set search_path = ''/i);
  assert.match(sql, /alter function public\.set_status_updated_at\(\) set search_path = ''/i);
  assert.match(sql, /from public\.stores s where s\.id = p_store_id and s\.is_active/i);
  assert.match(sql, /create or replace function public\.get_order_by_code\(p_id uuid, p_code text, p_store_slug text\)/i);
  assert.doesNotMatch(sql, /from public\.orders o\s+where o\.id = p_id and o\.tracking_code = p_code\s*$/i);
});

test("cliente envia somente uma chave de idempotência controlada", () => {
  const base = {
    customerName: "Cliente",
    customerPhone: "85999999999",
    fulfillment: "pickup",
    deliveryAreaId: null,
    address: null,
    payment: "Pix",
    changeFor: null,
    items: [{ mode: "acai", sizeId: "11111111-1111-4111-8111-111111111111", acaiTypeId: "22222222-2222-4222-8222-222222222222", sorveteIds: [], extrasIds: [] }],
  };

  const parsed = parseSafeOrderInput({ ...base, idempotencyKey: "homologacao-key-001" });
  assert.equal(parsed.idempotency_key, "homologacao-key-001");
  assert.throws(() => parseSafeOrderInput({ ...base, idempotencyKey: 42 }), OrderValidationError);
  assert.throws(() => parseSafeOrderInput({ ...base, idempotencyKey: "x" }), OrderValidationError);
});

test("fallback legado de INSERT direto foi removido da action de pedidos", async () => {
  const source = await readFile("app/cart/actions.ts", "utf8");
  assert.match(source, /rpc\("create_order_secure"/i);
  assert.match(source, /p_idempotency_key: payload\.idempotency_key/i);
  assert.doesNotMatch(source, /createLegacyOrderDuringRollout|\.from\("orders"\)\.insert/i);
});

test("ações legadas de catálogo atribuem explicitamente a loja Sertão", async () => {
  const source = await readFile("app/admin/actions.ts", "utf8");
  assert.match(source, /\.from\("stores"\)[\s\S]*\.eq\("slug", "sertao"\)/i);
  assert.match(source, /payload = \{ \.\.\.payload, store_id: storeId \}/i);
});
