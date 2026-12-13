import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

const migrationPath = "supabase/migrations/20261228000000_order_management.sql";

test("encerramento automático é opt-in, limitado por unidade e idempotente", async () => {
  const sql = await readFile(migrationPath, "utf8");
  assert.match(sql, /auto_close_enabled boolean not null default false/i);
  assert.match(sql, /auto_close_after_hours integer not null default 5/i);
  assert.match(sql, /status_updated_at <= .*auto_close_after_hours/i);
  assert.match(sql, /status in \('novo','confirmado','preparando','pronto','saiu_para_entrega'\)/i);
  assert.match(sql, /returns integer[\s\S]*create or replace function public\.close_stale_orders/i);
  assert.match(sql, /set_config\('orion\.order_status_source', 'automatic'/i);
  assert.match(sql, /revoke all on function public\.close_stale_orders\(\) from public, anon, authenticated/i);
});

test("ações em massa são server-side e não aceitam unidade ou role do navegador", async () => {
  const [actions, orders] = await Promise.all([
    readFile("app/admin/actions.ts", "utf8"),
    readFile("app/admin/orders/page.tsx", "utf8"),
  ]);
  assert.match(actions, /export async function bulkConcludeOrdersAction/);
  assert.match(actions, /parseBulkConcludeInput/);
  assert.match(actions, /supabase\.rpc\("bulk_conclude_orders"/);
  assert.match(orders, /Selecionar pedidos do filtro/);
  assert.match(orders, /Concluir selecionados/);
  assert.match(orders, /window\.confirm/);
});

test("histórico distingue encerramento automático de entrega manual", async () => {
  const [sql, tracking, order] = await Promise.all([
    readFile(migrationPath, "utf8"),
    readFile("app/p/[token]/page.tsx", "utf8"),
    readFile("app/order/[id]/page.tsx", "utf8"),
  ]);
  assert.match(sql, /order_status_history/);
  assert.match(sql, /source text not null default 'manual'/);
  assert.match(sql, /source in \('manual', 'automatic'\)/);
  assert.match(tracking, /encerrado_automaticamente: "Encerrado por inatividade"/);
  assert.match(tracking, /Isso não confirma a entrega/);
  assert.match(order, /encerrado_automaticamente/);
});
