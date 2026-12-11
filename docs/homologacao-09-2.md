# Homologação local — Comando 09.2

Data: 2026-12-10

## Estado

- A fundação comercial foi validada no banco PostgreSQL local isolado `orion_0912_homolog`.
- As migrations `20261213000000_commercial_features.sql` e `20261214000000_commercial_generalization.sql` foram aplicadas e reaplicadas localmente.
- Nenhuma migration ou alteração foi executada no Supabase remoto.
- O banco restaurado original foi preservado.

## Passou localmente

- Carrinho misto com açaí, sorvete, personalizados e milkshake.
- Recalculo server-side de preços, extras, peso, subtotal e total.
- Idempotência com payload igual e rejeição de payload diferente.
- Bloqueios de configuração desativada, limites inválidos e vínculos entre unidades.
- Limite de três endereços e um endereço principal.
- RLS das tabelas comerciais e funções `SECURITY DEFINER` com `search_path` seguro.
- `npm test`, TypeScript, build e `git diff --check`.

## Pendências antes de publicação

- Homologar Auth, Storage API e Realtime contra serviços reais.
- Executar testes reais de clonagem com sessão administrativa.
- Validar concorrência entre duas unidades fictícias.
- Definir transação/compensação para clonagem relacional e cópia de imagens.
- Validar constraints pendentes e catálogo completo da Taíba.
- Fazer backup atualizado antes de qualquer aplicação remota.

Os dados de homologação permanecem apenas no banco local isolado e não representam dados de produção.
