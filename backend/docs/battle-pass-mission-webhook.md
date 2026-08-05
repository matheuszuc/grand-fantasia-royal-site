# Passe de Batalha — Webhook de missoes e cron de Arena

Duas features complementares que concedem progresso do Passe de Batalha a partir
de eventos do jogo, sem exigir que o usuario interaja com o site.

## 1. `POST /api/battle-pass/mission-completed`

Endpoint publico consumido por um **watcher externo** (processo separado que roda
na VPS do jogo e monitora logs em tempo real). Este backend nao inicia nem
mantem esse watcher — so recebe eventos dele.

### Autenticacao

Header obrigatorio:

```
Authorization: Bearer <BATTLE_PASS_WEBHOOK_SECRET>
```

- Comparacao `timingSafeEqual` (evita side-channel).
- Se `BATTLE_PASS_WEBHOOK_SECRET` nao estiver definido, o endpoint responde
  `503 SERVICE_UNAVAILABLE` para todos (fail-closed em vez de fail-open).
- Bearer ausente ou nao coincidente: `401 UNAUTHORIZED` sem revelar motivo.

### Payload

```json
{
  "event": "mission_completed",
  "missionId": 8011,
  "playerId": 200000008,
  "characterName": "Maybank",
  "accountName": "maybank_login",
  "level": 52,
  "familyId": 1,
  "serverTimestamp": "2026/07/31 22:14:05",
  "receivedAt": "2026-07-31T22:14:07.123Z"
}
```

Campos obrigatorios: `event` (literal `"mission_completed"`), `missionId`
(inteiro >= 0), `accountName` (string 1-32). Demais campos sao opcionais.

`accountName` = `gf_ms.tb_user.mid` = `GameAccount.gameLogin` no Prisma.
Uma conta pode ter varios personagens (`gf_gs.player_characters.account_name`);
o vinculo com o usuario do site e sempre pela conta, nunca por personagem.

### Comportamento

1. Autentica.
2. Valida payload (400 em caso de malformacao).
3. Se `BATTLE_PASS_ELIGIBLE_QUEST_IDS` (CSV) estiver definida e `missionId` nao
   estiver nela: **200 no-op** com `reason: "unmapped_mission"`. (Se a CSV
   estiver vazia, aceita qualquer `missionId`.)
4. Resolve `accountName` -> `GameAccount(status="linked").userId`. Se nao
   encontrar: **200 no-op** com `reason: "unlinked_account"`.
5. Resolve o XP pelo `missionId` via `MISSION_XP_BY_ID`
   (`battle-pass.logic.ts`): missoes PvE (8011-8014) concedem 25 XP cada
   (~7min por missao, repetivel sem cooldown); a missao PvP 8010 ("matar 20
   pessoas") concede 200 XP (~30min, 2-4 partidas de Arena/Battlefield).
   `missionId` fora dessa tabela -> **200 no-op** com `reason:
   "unmapped_mission"`, mesmo com a allowlist vazia.
6. Chama `battlePassService.grantQuestXpForCompletion(userId, sourceReference,
   xpAmount)` com `sourceReference = "mission:<missionId>:<accountName>:<serverTimestamp ou receivedAt>"`
   (sem discriminador de evento se nenhum dos dois vier no payload). A dedup e
   natural via `BattlePassXpEvent` unique `(seasonId, userId, source,
   sourceReference)`.
7. Retorna sempre `200 OK` em cenarios esperados. Corpo:
   - `{ "applied": true, "grantedXp": <n> }` no caminho feliz.
   - `{ "applied": false, "reason": "..." }` para no-ops.
     Reasons: `unmapped_mission`, `unlinked_account`, `duplicate`, `blocked`
     (limite diario/total do Passe atingido), `not_started` (Passe nao iniciado
     ou Discord nao vinculado no site).

O watcher nao precisa interpretar o corpo, so o status. `200` para tudo que nao
seja falha real evita retentativas do watcher em cenarios "esperados".

### Idempotencia

A chave de dedup inclui `serverTimestamp` (ou `receivedAt` se o primeiro nao
vier) como discriminador de evento, alem de `missionId`/`accountName`.
Reenvio do MESMO evento (mesmo timestamp, tipicamente retry de rede do
watcher) e sempre no-op via unique constraint em `battle_pass_xp_events`.
Entregas legitimas repetidas de missoes repetiveis (8011-8014), que tem
timestamps diferentes, concedem XP normalmente a cada entrega. Segue o padrao
do webhook do Inter (`inter-webhook.service.ts`).

## 2. Cron interno de vitorias de Arena

Rotina periodica (padrao a cada 10 min, configuravel via
`BATTLE_PASS_ARENA_CRON_EXPRESSION`) que concede **1 bloco de progresso do Passe
a cada N vitorias novas de Arena dentro do mes** (padrao N=5, configuravel via
`BATTLE_PASS_ARENA_WINS_PER_BLOCK`). Cada bloco concede `ARENA_WIN_BLOCK_XP` =
125 XP (`battle-pass.logic.ts`) — ~50min de jogo (5 vitorias de ~10min cada),
propositalmente a rota menos eficiente por minuto entre as fontes de XP (e
alternativa para classes de suporte que nao contam kills em PvP).

O cron e registrado em `server.ts` (processo real do servidor), nao em
`buildApp()` — `buildApp()` roda em praticamente todo teste de rota via
`app.inject()`, e um `node-cron` ativo deixaria um timer pendurado, impedindo o
processo `node --test` de encerrar sozinho apos os testes passarem.

Nao ha watcher externo. Toda a logica roda dentro deste backend.

### Fonte dos dados

- `gf_gs.battlefield_career` (somente leitura) — mesma fonte do Hall da Fama.
  Coluna `win_count` e cumulativa (nao reseta sozinha no jogo).
- `gf_gs.player_characters` (somente leitura) — mapeia `account_name` (=
  `mid`) para `given_name` (nome do personagem, unico). Filtra
  `deleted_time = 0`.

### Baseline mensal

Nova tabela `arena_win_baselines` no banco do **site** (nunca escreve no banco
do jogo). Chave unica `(user_id, year, month)`. Na primeira execucao do mes
para cada usuario, grava `baseline_win_count` = soma de `win_count` de todos
os seus personagens ativos. Nas execucoes seguintes, `vitorias_novas =
soma_atual - baseline_win_count`, e concede `floor(vitorias_novas / N) -
blocks_granted` blocos novos.

Cada bloco concedido gera um `BattlePassXpEvent` com `source = "ARENA_WIN"` e
`sourceReference = "arena:YYYY-MM:block-<n>"`. A unique constraint garante que
reexecucoes rapidas do cron nao dupliquem progresso.

### Casos tratados

- **Usuario sem personagem ativo**: pulado (nao cria baseline).
- **Usuario sem conta linkada**: nunca entra na rotina (so iteramos
  `GameAccount(status="linked")`).
- **Reset administrativo no jogo** (`win_count` atual < baseline): trata como
  "0 vitorias novas", loga com nivel `warn` para investigacao manual, nao
  rebaixa o baseline automaticamente.
- **Multipla conta por usuario**: soma `win_count` de todos os personagens de
  todas as contas linkadas ao usuario.
- **Virada de mes**: proxima execucao cria automaticamente novo baseline
  (unique `(user_id, year, month)`), efetivamente "resetando" o contador do
  ciclo.

### Variaveis de ambiente

```
BATTLE_PASS_WEBHOOK_SECRET=<>=16 chars>   # obrigatorio em prod
BATTLE_PASS_ELIGIBLE_QUEST_IDS=8010,8011,8012,8013,8014
BATTLE_PASS_ARENA_CRON_EXPRESSION=*/10 * * * *   # vazio desativa
BATTLE_PASS_ARENA_WINS_PER_BLOCK=5
```
