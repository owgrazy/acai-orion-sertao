# Manifesto de implantação — Órion Delivery

Este manifesto é preparatório. Nenhuma migration foi executada no Supabase
remoto.

## Baseline e histórico remoto

- O banco remoto possui a estrutura legada já aplicada manualmente.
- Histórico registrado remotamente: `20261210214142_prevent_profile_role_escalation`.
- `20260824000000_local_base_schema.sql` é somente bootstrap local.
- `20260825000000_secure_rls_and_orders.sql` não deve ser reaplicada sem
  comprovação formal do estado remoto.

## Ordem proposta após o baseline legado

1. `20261211000000_multistore_foundation.sql`
2. `20261211010000_order_stability_multistore.sql`
3. `20261212000000_store_context.sql`
4. `20261213000000_commercial_features.sql`
5. `20261214000000_commercial_generalization.sql`
6. `20261215000000_local_commercial_homologation.sql`
7. `20261216000000_commercial_limits_and_tiers.sql`
8. `20261217000000_store_operations.sql`
9. `20261218000000_standardize_sertao_commercial.sql`
10. `20261219000000_commercial_global_toggle.sql`
11. `20261221000000_public_tracking_token.sql`
12. `20261222000000_order_short_code_trigger.sql`
13. `20261223000000_profile_store_preference.sql`
14. `20261224000000_product_categories.sql`
15. `20261225000000_validate_multistore_constraints.sql`

## Exclusivamente locais

- `supabase/local/20261220000000_standardize_initial_commercial_tiers.sql`
- `supabase/local-taiba-commercial.sql`
- `supabase/local-commercial-smoke.sql`
- `supabase/seed.sql`
- `supabase/migrations/20260824000000_local_base_schema.sql`
- dumps, manifestos de Storage, `.env.local` e logs de homologação.

O script de tiers iniciais não deve ser registrado nem executado em produção.
O histórico local que já contém a versão antiga `20261220000000` não deve ser
reparado manualmente no remoto.

## Pré e pós-validação

Antes: backup lógico recente, manifesto/backup do Storage, contagens e hashes
de pedidos/produtos, confirmação de janela e teste de rollback.

Depois: `convalidated` das sete constraints, contagens do Sertão, catálogo,
criação de pedido, tracking histórico/novo, login, admin, Storage e Realtime.
