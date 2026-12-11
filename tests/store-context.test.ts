import test from "node:test";
import assert from "node:assert/strict";
import { getStoreSlugFromPathname, storePath } from "../lib/store-client.ts";
import { readFileSync } from "node:fs";

test("store routes are contextual and preserve legacy Sertão paths", () => {
  assert.equal(getStoreSlugFromPathname("/sertao/menu"), "sertao");
  assert.equal(getStoreSlugFromPathname("/taiba/cart"), "taiba");
  assert.equal(getStoreSlugFromPathname("/menu"), "sertao");
  assert.equal(storePath("sertao", "/menu"), "/menu");
  assert.equal(storePath("taiba", "/menu"), "/taiba/menu");
});

test("pedido por loja usa RPC segura e não aceita INSERT direto", () => {
  const source = readFileSync("app/cart/actions.ts", "utf8");
  assert.match(source, /create_order_secure/);
  assert.doesNotMatch(source, /\.from\(["']orders["']\)\.insert/);
  assert.match(source, /p_store_id/);
});

test("clone de catálogo não copia clientes, pedidos ou memberships", () => {
  const source = readFileSync("app/admin/actions.ts", "utf8");
  const clone = source.slice(source.indexOf("export async function cloneStoreCatalogAction"));
  assert.match(clone, /cloneStoreCatalogAction/);
  assert.doesNotMatch(clone, /from\("(profiles|orders|store_memberships)"\)[\s\S]*insert/i);
  assert.match(clone, /existingByKey/);
  assert.match(clone, /productMap\.set\(product\.id, targetId\)/);
  assert.doesNotMatch(clone, /if \(toInsert\.length === 0\) return \{ ok: true \}/);
});
