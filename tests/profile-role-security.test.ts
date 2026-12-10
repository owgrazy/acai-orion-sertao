import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test from "node:test";

test("hotfix fixa role de novos perfis e não usa role de metadata", async () => {
  const sql = await readFile(
    "supabase/migrations/20261210214142_prevent_profile_role_escalation.sql",
    "utf8"
  );

  assert.match(sql, /create or replace function public\.handle_new_user\(\)/i);
  assert.match(sql, /security definer/i);
  assert.match(sql, /set search_path = ''/i);
  assert.match(sql, /new\.raw_user_meta_data->>'full_name'/i);
  assert.match(sql, /new\.raw_user_meta_data->>'phone'/i);
  assert.match(sql, /\n\s*'customer'\s*\n/i);
  assert.doesNotMatch(sql, /raw_user_meta_data->>'role'/i);
  assert.match(sql, /revoke execute on function public\.handle_new_user\(\) from public, anon, authenticated/i);
  assert.match(sql, /revoke insert \(role\) on public\.profiles from public, anon, authenticated/i);
  assert.match(sql, /revoke update \(role, id\) on public\.profiles from public, anon, authenticated/i);
});

test("hotfix preserva o trigger existente e não altera dados", async () => {
  const sql = await readFile(
    "supabase/migrations/20261210214142_prevent_profile_role_escalation.sql",
    "utf8"
  );

  assert.doesNotMatch(sql, /drop trigger|create trigger|delete from|update public\.profiles\s+set/i);
});
