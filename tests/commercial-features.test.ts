import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { estimateWeightGrams, nextCommercialSuggestion, paidExtrasCount, selectCommercialTier } from "../lib/commercial.ts";

const tiers = [5, 10, 15, 26.99, 47.99].map((value, index) => ({ threshold_cents: Math.round(value * 100), included_extras: [2, 3, 4, 6, 7][index] }));

test("faixas comerciais usam o valor individual em centavos", () => {
  assert.equal(selectCommercialTier(499, tiers), null);
  assert.equal(selectCommercialTier(500, tiers)?.included_extras, 2);
  assert.equal(selectCommercialTier(999, tiers)?.included_extras, 2);
  assert.equal(selectCommercialTier(1000, tiers)?.included_extras, 3);
  assert.equal(selectCommercialTier(2698, tiers)?.included_extras, 4);
  assert.equal(selectCommercialTier(2699, tiers)?.included_extras, 6);
  assert.equal(selectCommercialTier(4799, tiers)?.included_extras, 7);
  assert.equal(selectCommercialTier(1899, tiers)?.included_extras, 4);
  assert.equal(selectCommercialTier(1900, tiers)?.included_extras, 4);
  assert.equal(selectCommercialTier(2199, tiers)?.included_extras, 4);
  assert.equal(selectCommercialTier(3999, tiers)?.included_extras, 6);
  assert.equal(selectCommercialTier(4798, tiers)?.included_extras, 6);
});

test("peso é estimativa do valor base por kg e extras pagos não alteram o peso", () => {
  assert.equal(estimateWeightGrams(2300, 51.99), 442);
  assert.equal(paidExtrasCount(8, 6), 2);
  assert.deepEqual(nextCommercialSuggestion(2300, tiers), { additionalCents: 399, thresholdCents: 2699, includedExtras: 6 });
});

test("estrutura comercial generalizada e carrinho misto permanecem server-side", () => {
  const migration = readFileSync("supabase/migrations/20261214000000_commercial_generalization.sql", "utf8");
  const orderMigration = readFileSync("supabase/migrations/20261213000000_commercial_features.sql", "utf8");
  assert.match(migration, /commercial_configurations/);
  assert.match(migration, /commercial_selection_groups/);
  assert.match(migration, /validate_commercial_tier_link/);
  assert.match(orderMigration, /v_proxy_items/);
  assert.match(orderMigration, /commercial_config_id/);
  assert.match(orderMigration, /create_order_secure_for_store/);
});
