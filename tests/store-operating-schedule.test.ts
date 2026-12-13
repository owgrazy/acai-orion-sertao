import assert from "node:assert/strict";
import { test } from "node:test";
import fs from "node:fs";

const migration = fs.readFileSync("supabase/migrations/20261227000000_store_operating_schedule.sql", "utf8");
const home = fs.readFileSync("app/page.tsx", "utf8");
const admin = fs.readFileSync("app/admin/store/page.tsx", "utf8");

test("migration cria agenda semanal e exceções isoladas por unidade", () => {
  assert.match(migration, /create table if not exists public\.store_operating_hours/);
  assert.match(migration, /primary key \(store_id, weekday\)/);
  assert.match(migration, /create table if not exists public\.store_schedule_exceptions/);
  assert.match(migration, /temporary_closed_until/);
  assert.match(migration, /save_store_schedule/);
});

test("disponibilidade usa fuso, exceções, fechamento temporário e protege o INSERT", () => {
  assert.match(migration, /get_store_operating_state/);
  assert.match(migration, /America\/Fortaleza/);
  assert.match(migration, /orders_enforce_store_operating_schedule/);
  assert.match(migration, /is_store_open_for_order/);
  assert.match(migration, /create_order_secure_for_store/);
});

test("homepage calcula categorias pelo catálogo completo e não pelos cards destacados", () => {
  assert.match(home, /const fullCatalog = \(catalog \?\? \[\]\)/);
  assert.match(home, /catalogTypes: fullCatalog\.map/);
  assert.match(home, /catalogTypes \?\? \[\]/);
});

test("painel exibe os sete dias, exceções e fechamento temporário", () => {
  assert.match(admin, /Funcionamento semanal/);
  assert.match(admin, /schedule\.map/);
  assert.match(admin, /Adicionar data especial/);
  assert.match(admin, /datetime-local/);
  assert.match(admin, /updateStoreScheduleAction/);
});
