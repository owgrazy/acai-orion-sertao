import test from "node:test";
import assert from "node:assert/strict";
import { getStoreSlugFromPathname, hasExplicitStoreContext, storePath } from "../lib/store-client.ts";
import { readFileSync } from "node:fs";

test("store routes are contextual and preserve legacy Sertão paths", () => {
  assert.equal(getStoreSlugFromPathname("/sertao/menu"), "sertao");
  assert.equal(getStoreSlugFromPathname("/taiba/cart"), "taiba");
  assert.equal(getStoreSlugFromPathname("/admin/taiba/products"), "taiba");
  assert.equal(getStoreSlugFromPathname("/admin/taiba/store"), "taiba");
  assert.equal(getStoreSlugFromPathname("/admin/products"), "sertao");
  assert.equal(getStoreSlugFromPathname("/menu"), "sertao");
  assert.equal(storePath("sertao", "/menu"), "/menu");
  assert.equal(storePath("taiba", "/menu"), "/taiba/menu");
  assert.equal(hasExplicitStoreContext("/"), false);
  assert.equal(hasExplicitStoreContext("/login"), false);
  assert.equal(hasExplicitStoreContext("/taiba/login"), true);
});

test("seleção de unidade e carrinho preservam o contexto da loja", () => {
  const home = readFileSync("app/page.tsx", "utf8");
  const cart = readFileSync("app/cart/page.tsx", "utf8");
  assert.match(home, /primaryLabel="Quero fazer meu pedido"/);
  assert.match(home, /id="unidades"/);
  assert.match(home, /Entrar \/ Criar conta/);
  assert.match(home, /secondaryLabel=\{isLogged \? "Minha conta" : "Entrar \/ Criar conta"\}/);
  assert.match(cart, /addToCart\(cloned, storeSlug\)/);
  assert.match(cart, /isStoreOpen\(storeSlug\)/);
  assert.match(cart, /checkout-store-context__icon/);
  assert.match(cart, /Unidade do seu pedido/);
  assert.match(cart, /checkout-store-context__status/);
  assert.match(cart, /checkout-store-context__address/);
  assert.match(cart, /store-switch-link/);
  assert.match(cart, /returnTo=/);
  assert.match(cart, /Cada unidade possui seu próprio cardápio/);
});

test("cadastro geral exige unidade de origem e login preserva retorno seguro", async () => {
  const login = readFileSync("app/login/page.tsx", "utf8");
  assert.match(login, /Unidade de origem/);
  assert.match(login, /origin_store_slug: origin/);
  assert.match(login, /safeInternalPath/);
  assert.match(login, /!value\.startsWith\("\/\/"\)/);
  assert.match(login, /hasUnitContext \? storePath\(storeSlug, "\/menu"\) : "\/"/);
});

test("página da unidade explica compra sem conta e oferece cadastro opcional", async () => {
  const page = readFileSync("app/[slug]/page.tsx", "utf8");
  assert.match(page, /Você não precisa criar uma conta para pedir/);
  assert.match(page, /Mais praticidade nos seus próximos pedidos/);
  assert.match(page, /Criar minha conta/);
  assert.match(page, /secondaryLabel=\{isLogged \? "Minha conta" : "Entrar \/ Criar conta"\}/);
  assert.match(page, /!isLogged \? <section className="page-container unit-account-prompt"/);
});

test("cabeçalho mostra Minha conta somente para clientes autenticados", async () => {
  const header = readFileSync("components/AppHeader.tsx", "utf8");
  assert.match(header, /isLogged \? <Link className="header-account"[^>]*>Olá, \{userName\}<\/Link>/);
  assert.match(header, /split\(\/\\s\+\/\)\[0\]/);
  assert.match(header, /!isLogged \? <MenuLink href=\{login\}[^>]*>Entrar \/ Cadastrar<\/MenuLink>/);
});

test("pedido por loja usa RPC segura e não aceita INSERT direto", () => {
  const source = readFileSync("app/cart/actions.ts", "utf8");
  assert.match(source, /create_order_secure/);
  assert.doesNotMatch(source, /\.from\(["']orders["']\)\.insert/);
  assert.match(source, /p_store_id/);
});

test("carrinhos são separados por visitante, conta e unidade", () => {
  const cart = readFileSync("lib/cart.ts", "utf8");
  const menu = readFileSync("app/menu/page.tsx", "utf8");
  const checkout = readFileSync("app/cart/page.tsx", "utf8");
  assert.match(cart, /activeOwnerKey/);
  assert.match(cart, /mergeGuestCartIntoAccount/);
  assert.match(cart, /CART_UPDATED_EVENT/);
  assert.match(cart, /Legacy carts have no trustworthy owner/);
  assert.match(menu, /onAuthStateChange/);
  assert.match(menu, /cartReady && cartCount > 0/);
  assert.match(checkout, /submittedItemIds/);
  assert.match(checkout, /preserving anything added while it was being processed/);
  assert.match(checkout, /setCart\(remainingItems, storeSlug\)/);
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
