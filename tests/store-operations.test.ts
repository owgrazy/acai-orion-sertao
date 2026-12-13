import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";
import { parseStoreProfileInput } from "../lib/admin/validation.ts";

const migrationPath = "supabase/migrations/20261217000000_store_operations.sql";
const orderMigrationPath = "supabase/migrations/20261211010000_order_stability_multistore.sql";
const commercialToggleMigrationPath = "supabase/migrations/20261219000000_commercial_global_toggle.sql";

test("configuração da unidade valida contato, horários e endereço", () => {
  const result = parseStoreProfileInput({ name: "Taíba", short_description: "Açaí na praia", address_street: "Rua A", address_number: "10", address_neighborhood: "Centro", address_city: "São Gonçalo", address_complement: "Loja 2", address_reference: "Ao lado da praça", maps_url: "https://maps.google.com/?q=taiba", whatsapp: "(85) 99999-0000", open_time: "17:00", close_time: "01:00", force_closed: false });
  assert.equal(result.whatsapp, "5585999990000");
  assert.equal(result.close_time, "01:00");
  assert.throws(() => parseStoreProfileInput({ name: "Taíba", whatsapp: "123", open_time: "17:00", close_time: "23:00", force_closed: false }));
});

test("migration expõe perfil público por unidade e salvamento comercial atômico", async () => {
  const sql = (await readFile(migrationPath, "utf8")) + "\n" + (await readFile(orderMigrationPath, "utf8"));
  assert.match(sql, /get_store_profile_public\(p_slug text\)/i);
  assert.match(sql, /save_store_profile\(p_store_id uuid, p_data jsonb\)/i);
  assert.match(sql, /save_commercial_configuration_atomic\(/i);
  assert.match(sql, /security invoker/i);
  assert.match(sql, /is_open boolean/i);
  assert.match(sql, /public_ordering_enabled/);
  assert.match(sql, /open_time::time = v_store\.close_time::time/);
  assert.match(sql, /grant execute on function public\.get_store_profile_public\(text\) to anon, authenticated/i);
  assert.match(sql, /grant execute on function public\.storage_store_id\(text\) to authenticated/i);
});

test("foto da unidade usa fluxo protegido e não a primeira imagem do catálogo", async () => {
  const route = await readFile("app/api/admin/store-images/route.ts", "utf8");
  const auth = await readFile("lib/auth/require-admin.ts", "utf8");
  const page = await readFile("app/admin/store/page.tsx", "utf8");
  const home = await readFile("app/page.tsx", "utf8");
  const cart = await readFile("app/cart/page.tsx", "utf8");
  assert.match(route, /requireStoreAdmin/);
  assert.match(auth, /global: true as const, storeId: store\.id/);
  assert.match(route, /Informe a unidade da imagem/);
  assert.doesNotMatch(route, /formData\.get\("storeSlug"\) \|\| "sertao"/);
  assert.match(route, /5 \* 1024 \* 1024/);
  assert.match(route, /store-cover/);
  assert.match(page, /setPreviewUrl\(URL\.createObjectURL\(file\)\)/);
  assert.match(page, /A seleção só será enviada ao salvar/);
  assert.match(page, /localStorage/);
  assert.match(page, /setCoverError/);
  assert.doesNotMatch(page, /onChange=\{\(e\) => \{ const file = e\.target\.files\?\.\[0\]; if \(file\) void upload/);
  assert.match(home, /cover_image_url/);
  assert.doesNotMatch(home, /featured\[store\.slug\]\?\./);
  assert.doesNotMatch(cart, /NEXT_PUBLIC_WHATSAPP_NUMBER/);
  assert.match(cart, /Finalizar pedido no \$\{storeProfile\?\.name \|\| storeSlug\} pelo WhatsApp/);
});

test("salvamento comercial da interface usa uma única ação atômica", async () => {
  const page = await readFile("app/admin/[slug]/commercial/page.tsx", "utf8");
  const actions = await readFile("app/admin/actions.ts", "utf8");
  assert.match(page, /saveCommercialConfigurationAction/);
  assert.match(actions, /save_commercial_configuration_atomic/);
});

test("ação de perfil separa estado do formulário dos campos editáveis", async () => {
  const actions = await readFile("app/admin/actions.ts", "utf8");
  const start = actions.indexOf("export async function updateStoreProfileAction");
  const end = actions.indexOf("export async function updateOrderStatusAction");
  const body = actions.slice(start, end);
  assert.match(body, /parseStoreProfileInput\(\{/);
  assert.match(body, /value\.name/);
  assert.doesNotMatch(body, /cover_image_url: value\.cover_image_url/);
  assert.doesNotMatch(body, /id: value\.id/);
});

test("controle geral preserva modalidades e bloqueia venda personalizada no servidor", async () => {
  const sql = await readFile(commercialToggleMigrationPath, "utf8");
  const commercialOrder = await readFile("supabase/migrations/20261215000000_local_commercial_homologation.sql", "utf8");
  const actions = await readFile("app/admin/actions.ts", "utf8");
  const page = await readFile("app/admin/[slug]/commercial/page.tsx", "utf8");
  const menu = await readFile("app/menu/page.tsx", "utf8");
  const cartActions = await readFile("app/cart/actions.ts", "utf8");
  assert.match(sql, /store_commercial_settings/);
  assert.match(commercialOrder, /not coalesce\(\(select cs\.custom_enabled/);
  assert.match(commercialOrder, /create_order_secure_commercial/);
  assert.match(actions, /setCommercialSalesEnabledAction/);
  assert.match(actions, /setCommercialConfigurationEnabledAction/);
  assert.match(page, /Permitir vendas por valor personalizado/);
  assert.match(page, /Ativa individualmente/);
  assert.match(page, /No modo automático, novos produtos elegíveis entram sozinhos/);
  assert.match(menu, /commercialConfigs\.some/);
  assert.match(cartActions, /temporariamente desativadas/);
});

test("página inicial usa o perfil público oficial e não o horário legado", async () => {
  const home = await readFile("app/page.tsx", "utf8");
  const header = await readFile("components/AppHeader.tsx", "utf8");
  assert.match(home, /get_store_profile_public/);
  assert.doesNotMatch(home, /select\("slug,name,is_active,public_ordering_enabled,open_time,close_time/);
  assert.match(home, /store-card__status \$\{available/);
  assert.match(header, /hasExplicitStoreContext/);
});

test("atualização de autenticação é deferida para não disputar o lock interno do Supabase", async () => {
  const header = await readFile("components/AppHeader.tsx", "utf8");
  assert.match(header, /loadingUserRef/);
  assert.match(header, /setTimeout\(\(\) => void loadUser\(\), 0\)/);
  assert.match(header, /internal auth lock/);
});
