# Auditoria de Endpoints da Tool no Backend Royal

Data: 2026-07-30

Escopo: somente `D:\Grand Fantasia Royal\grand-fantasia-royal`. O Universe nao foi alterado.

## Endpoints Auditados

| Endpoint | Metodo | Controller | Service | Banco/tabela | Validacoes | Auditoria | Outros consumidores | Decisao |
|---|---|---|---|---|---|---|---|---|
| `/api/admin/battle-pass/current` | GET | `battle-pass.controller.ts#getCurrentBattlePassController` | `battle-pass.service.ts#getCurrentSeasonWithRewards` | `battle_pass_seasons`, `battle_pass_rewards`, catalogo `items` | API key `battle_pass`, rate limit leitura | Sem escrita | Tool/admin externo; rota oficial | KEEP_BACKEND |
| `/api/admin/battle-pass/catalog` | GET | `battle-pass.controller.ts#getBattlePassCatalogController` | `battle-pass.service.ts#getCurrentBattlePassCatalog` | `battle_pass_seasons`, `battle_pass_rewards`, `items` | API key `battle_pass`, rate limit leitura | Sem escrita | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/api/admin/battle-pass/current/levels/:level/:track` | PUT/DELETE | `battle-pass.controller.ts#put/deleteCurrentBattlePassRewardSlotController` | `battle-pass.service.ts#upsert/deleteCurrentRewardSlot` | `battle_pass_rewards`, `payment_audit_logs` | API key `battle_pass`, JSON, rate limit escrita, confirmationCode | Audit de atualizacao/remocao de recompensa | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/admin/battle-pass/current/levels/:level/:track` | PUT/DELETE | mesmo controller acima | mesmo service acima | mesmas tabelas | API key `battle_pass`, JSON, rate limit escrita, confirmationCode | Audit de atualizacao/remocao | Rota de compatibilidade | KEEP_BACKEND |
| `/admin/rewards/config` | GET/PUT | `admin-rewards.controller.ts` | `reward-cycle.service.ts#get/replaceAdminRewardScaleConfig` | `reward_tiers`, `reward_tier_options`, `reward_option_contents`, `payment_audit_logs` | API key `reward_scale` ou `*`; PUT exige JSON e confirmationCode | `ADMIN_REWARD_SCALE_CONFIG_REPLACED` | Tool Royal V2 | KEEP_BACKEND |
| `/admin/rewards/active-users` | GET | `admin-rewards.controller.ts#getAdminActiveRewardUsersController` | `reward-cycle.service.ts#getAdminActiveRewardUsers` | `user_reward_cycles`, `user_reward_tier_claims`, `reward_tiers`, `users`, `game_accounts` | API key `reward_scale` ou `*`; page/pageSize/search/rank/points/pending/sort validados | Sem escrita | Novo contrato da Tool | KEEP_BACKEND |
| `/admin/rewards/reset-user` | POST | `admin-rewards.controller.ts#postAdminResetRewardScaleUserController` | `reward-cycle.service.ts#resetUserActiveCycle` | `user_reward_cycles`, `user_reward_tier_claims`, `payment_audit_logs` | API key `reward_scale` ou `*`, JSON, rate limit, confirmationCode; resolve por `userId` ou `gameLogin` | `ADMIN_REWARD_SINGLE_RESET`, sem segredo/codigo | Tool Royal V2 | KEEP_BACKEND |
| `/admin/rewards/reset` | POST | `admin-rewards.controller.ts#postAdminResetRewardScaleController` | `reward-cycle.service.ts#resetAllActiveCycles` | `user_reward_cycles`, `user_reward_tier_claims`, `payment_audit_logs` | API key `reward_scale` ou `*`, JSON, rate limit, confirmationCode, `confirmationText = RESETAR TODAS` | `ADMIN_REWARD_MASS_RESET` em falha e `REWARD_CYCLE_MASS_RESET` em sucesso, sem segredo/codigo | Tool Royal V2; antes estava preso ao admin web cookie/CSRF | KEEP_BACKEND |
| `/admin/rewards/grant-tier` | POST | `admin-rewards.controller.ts#postAdminGrantRewardTierController` | `reward-cycle.service.ts#adminGrantTier` | `user_reward_cycles`, `user_reward_tier_claims`, `reward_deliveries`, `payment_audit_logs` | API key `reward_scale` ou `*`, JSON, rate limit, confirmationCode, conta via `gameLogin`, tier ativo | `ADMIN_REWARD_GRANT_TIER`; delivery manual, sem entrega real | Tool Royal V2 | KEEP_BACKEND |
| `/admin/rewards/set-progress` | POST | `admin-rewards.controller.ts#postAdminSetRewardProgressController` | `reward-cycle.service.ts#adminSetProgress` | `user_reward_cycles`, `payment_audit_logs` | API key `reward_scale` ou `*`, JSON, rate limit, confirmationCode, amount com piso 0 | `ADMIN_REWARD_SET_PROGRESS` e `ADMIN_REWARD_PROGRESS_SET` | Tool Royal V2 | KEEP_BACKEND |
| `/api/admin/ranking/snapshot` | POST | `ranking.controller.ts#postAdminSnapshotRankingController` | `ranking-cron.service.ts#runMonthlyRankingJob` | GF `battlefield_career`, site `ranking_monthly_snapshots`, `ranking_monthly_champions` | API key `ranking_snapshot` ou `*`, JSON, rate limit, confirmationCode | Audit no fluxo de snapshot | Cron externo/Tool | KEEP_BACKEND |
| `/internal/life-admin/finance/summary` | GET | `dashboard.controller.ts#getFinanceSummaryController` | `finance.service.ts` | `orders`, `payments`, `wallet_transactions`, `reward_deliveries` | API key `revenue_dashboard` ou `*`, rate limit leitura | Sem escrita | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/internal/life-admin/finance/timeseries` | GET | `dashboard.controller.ts#getFinanceTimeseriesController` | `finance.service.ts` | mesmas tabelas financeiras | API key `revenue_dashboard` ou `*` | Sem escrita | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/internal/life-admin/finance/sources` | GET | `dashboard.controller.ts#getFinanceSourcesController` | `finance.service.ts` | mesmas tabelas financeiras | API key `revenue_dashboard` ou `*` | Sem escrita | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/internal/life-admin/finance/royal-coin-packages` | GET | `dashboard.controller.ts#getFinanceRoyalCoinPackagesController` | `finance.service.ts` | `store_packages` | API key `revenue_dashboard` ou `*` | Sem escrita | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/internal/life-admin/finance/transactions` | GET | `dashboard.controller.ts#getFinanceTransactionsController` | `finance.service.ts` | `orders`, `payments`, `wallet_transactions` | API key `revenue_dashboard` ou `*` | Sem escrita | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/internal/life-admin/finance/integrity` | GET | `dashboard.controller.ts#getFinanceIntegrityController` | `finance.service.ts` | financeiro site | API key `revenue_dashboard` ou `*` | Sem escrita | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/internal/life-admin/finance/gateway-health` | GET | Nao encontrado | Nao encontrado | Nao encontrado | Nao registrado | Nao existe | Inventario da Tool cita, mas backend atual nao confirma | NEEDS_REVIEW |
| `/admin/dashboard/revenue` | GET | `dashboard.controller.ts#getAdminRevenueDashboardController` | `dashboard.service.ts#getMonthlyRevenue` | `orders`, `payments` | API key `revenue_dashboard` ou `*`; month/year obrigatorios | Sem escrita | Life Admin Tool Royal V2 | KEEP_BACKEND |
| `/admin/security/daily-report` | GET | Nao encontrado | Nao encontrado | Nao encontrado | Apenas comentarios de env existem | Nao existe | Inventario da Tool cita, mas backend atual nao confirma | NEEDS_REVIEW |
| `/auth/reset-password` | POST | `auth.controller.ts#resetPasswordController` | `auth.service.ts#resetPassword`, `password-synchronization.service.ts` | `users`, `password_reset_tokens`, GF `tb_user`/`accounts` via `game-account.service` | Origin, JSON, rate limit, token de reset, politica de senha | `PASSWORD_SYNC_SUCCEEDED/FAILED`, sem senha/token | Fluxo publico do site; nao ha endpoint interno admin no backend atual | KEEP_BACKEND |
| `/auth/change-password` | POST | `auth.controller.ts#changePasswordController` | `auth.service.ts#changePassword`, `password-synchronization.service.ts` | mesmas tabelas de senha | Origin, JSON, rate limit, sessao, CSRF | `PASSWORD_SYNC_SUCCEEDED/FAILED`, sem senha/token | Site autenticado | KEEP_BACKEND |
| `/admin/game/credit-ap` | POST | Nao registrado | Fluxo interno: `game-delivery.service#createCreditApDeliveryTx/processDeliveryById`, `gf-database.service#creditAp` | Site `game_deliveries`, `reward_deliveries`, `payment_audit_logs`; GF `tb_user.pvalues` | Como rota admin nao existe. Fluxo oficial de compra tem idempotencia por order, conta vinculada, tentativas e auditoria | `GAME_DELIVERY_*` | Pagamentos reais usam fila interna, nao rota admin | HYBRID_REQUIRED |
| `/admin/game/send-item` | POST | Nao registrado | Fluxo interno: `createRewardBoxDeliveryTx/createDailyLoginItemDeliveryTx/createBattlePassItemDeliveryTx`, `gf-database.service#insertRewardBox` | Site `game_deliveries`, claims; GF `item_receivable` | Como rota admin nao existe. Fluxos oficiais validam allowlist dinamica, idempotencia e auditoria | `GAME_DELIVERY_*` | Escala, Login Diario e Battle Pass | HYBRID_REQUIRED |
| `/admin/game/adjust-prestige` | POST | Nao encontrado | Nao encontrado | Nao encontrado | Nao ha catalogo/limites no backend atual | Nao existe | Inventario da Tool pendente | NEEDS_REVIEW |
| `/admin/game/ban` | POST | Nao encontrado | Nao encontrado | Nao encontrado | Nao ha regra de byauthority/site-session no backend atual | Nao existe | Inventario da Tool pendente | NEEDS_REVIEW |
| `/admin/game/inventory` | GET | Nao encontrado | Nao encontrado | Nao encontrado | Nao registrado | Nao existe | Tool migrou para banco direto; nenhum consumidor no repo atual | DEPRECATE_FOR_DIRECT_DB |
| `/admin/game/item-holdings` | GET | Nao encontrado | Nao encontrado | Nao encontrado | Nao registrado | Nao existe | Tool migrou para banco direto; nenhum consumidor no repo atual | DEPRECATE_FOR_DIRECT_DB |
| `/admin/game/gold-ranking` | GET | Nao encontrado | Nao encontrado | Nao encontrado | Nao registrado | Nao existe | Tool migrou para banco direto; nenhum consumidor no repo atual | DEPRECATE_FOR_DIRECT_DB |
| `/admin/game/prestige-types` | GET | Nao encontrado | Nao encontrado | Nao encontrado | Nao registrado | Nao existe | Tool substituiu por catalogo estatico local; nenhum consumidor no repo atual | DEPRECATE_FOR_DIRECT_DB |

## Contratos da Escala

### `GET /admin/rewards/active-users`

Autenticacao: `X-Admin-Api-Key` com scope `reward_scale` ou `*`.

Parametros:

- `page`: inteiro, minimo 1, default 1.
- `pageSize`: inteiro, minimo 1, maximo 100, default 20.
- `search`: busca em `users.name`, `users.email` e `game_accounts.game_login`.
- `rank`: aceita `rank_1`...`rank_6` ou numero.
- `minPoints`/`maxPoints`: filtros sobre `user_reward_cycles.accumulated_up`.
- `pendingReward`: booleano.
- `sortBy`: `username`, `email`, `mid`, `points`, `currentRank`, `pendingRewards`, `updatedAt`.
- `sortDirection`: `asc` ou `desc`.

Resposta: `items`, `summary` e `pagination`. `characterName` retorna `null` porque este backend nao tem fonte confiavel de personagem principal. `currentCycle` usa `cycleNumber` como string, pois o modelo real nao guarda mes civil no ciclo.

### `POST /admin/rewards/reset-user`

Autenticacao: `X-Admin-Api-Key` com scope `reward_scale` ou `*`.

Payload:

```json
{
  "userId": "uuid",
  "confirmationCode": "codigo",
  "reason": "Reset administrativo"
}
```

Tambem aceita `gameLogin` para preservar compatibilidade com a Tool anterior. Exige ao menos `userId` ou `gameLogin`.

Regra real: fecha somente o ciclo ativo do usuario, marca `completedAt/resetAt`, cria novo ciclo ativo com `accumulatedUp = 0`, preserva claims/historico no ciclo anterior e registra auditoria. Nao apaga `user_reward_tier_claims`.

### `POST /admin/rewards/reset`

Autenticacao: `X-Admin-Api-Key` com scope `reward_scale` ou `*`.

Payload:

```json
{
  "confirmationCode": "codigo",
  "confirmationText": "RESETAR TODAS",
  "reason": "Inicio de novo ciclo"
}
```

Regra real: opera em lote dentro de transacao. Fecha ciclos ativos que possuem pontos ou claims, cria novo ciclo ativo zerado para cada usuario afetado e preserva historico. A segunda execucao imediata nao avanca ciclos vazios, porque ciclos ativos sem pontos e sem claims sao ignorados.

## Diagnostico do Reset

Causa raiz confirmada: `POST /admin/rewards/reset` estava registrado em `admin.routes.ts` sob o prefixo `/admin`, com `requireAdmin`, `requireCsrf`, `requireAllowedOrigin` e cookie de sessao. A Tool usa API key, como as demais rotas de `/admin/rewards/*`, entao recebia bloqueio de autenticacao/CSRF em vez do contrato da Tool.

Correcao aplicada: rota movida para `admin-rewards.routes.ts`, protegida por `requireAdminToolAuth("reward_scale")`, `adminWriteRateLimit` e `requireJsonContentType`.

## Regras do Ranking de Gold Para Query Direta

Nao ha endpoint `/admin/game/gold-ranking` neste backend atual. A evidencia existente esta em `env.ts/.env.example`:

- ha comentario para excluir contas staff/GM agregadas por gold/item-holdings;
- `GF_RANKING_EXCLUDED_ACCOUNTS` lista `account_names` extras;
- comentario cita `byauthority = 5` como flag tecnica de GM em `gf_ms`;
- nao ha confirmacao em codigo de `byauthority = 255` para banimento;
- nao ha campo de personagem deletado confirmado neste backend.

Regra entregue para a Tool: excluir contas em `GF_RANKING_EXCLUDED_ACCOUNTS` e contas GM identificadas por `byauthority = 5`; tratar `byauthority = 255`, personagem deletado e ban como `NEEDS_REVIEW` ate confirmar no schema real do GF.

## Scopes Confirmados

Scopes aceitos por `adminApiKeyScopeSchema`: `reward_scale`, `ranking_snapshot`, `revenue_dashboard`, `battle_pass`, `*`.

## Nao Removido

Nenhum endpoint foi removido definitivamente nesta rodada. Endpoints de consulta ja migrados pela Tool nao existem registrados neste backend atual; ficaram documentados como candidatos de deprecacao/remocao futura.
