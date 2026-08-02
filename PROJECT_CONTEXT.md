# PROJECT_CONTEXT.md — Grand Fantasia Royal / Site Universe

## Resumo executivo (10-15 linhas)

Plataforma web full-stack para um servidor privado de **Grand Fantasia**, escrita em pt-BR, com frontend React 19 + Vite 8 (raiz `src/`) e backend Fastify 5 + Prisma 6 + PostgreSQL (`backend/`). O escopo cobre autenticação própria (argon2id, sessão opaca via cookie httpOnly, CSRF, reCAPTCHA v3 + fallback por e-mail), painel do usuário, loja de pacotes "Unicoin" com pagamento **Asaas Pix** (Banco Inter é código legado ainda presente), escala de recompensas cíclica (ranks 1–6, caixas 60045–60050, meta 30000 AP), Battle Pass, Daily Login, Hall da Fama (snapshot mensal), integração com bancos do jogo (`gf_ms`, `gf_ls`, `gf_gs`) incluindo criação/sync de conta de jogo, OAuth com Discord, painel admin **somente-leitura** e uma **Wiki Royal / Codex** pública alimentada por importadores de arquivos `.ini` do cliente do jogo. A base de dados usa UUIDs, tabelas `snake_case` via `@map`, idempotência forte em toda escrita externa (chaves + índices únicos parciais) e transações com `SELECT ... FOR UPDATE` em qualquer fluxo financeiro. **Não há** ferramentas de packer/unpacker, DLL/hook C++ ou binary patcher no repositório — o único processamento de assets é um decodificador puro em Node (DDS→PNG) em `scripts/convert-dds-icons.mjs`. O pipeline de atualização do jogo (`npm run update-game-data` no backend) roda 8 etapas encadeadas: ícones → itens → spells → encantamentos → craft → equip-sets → lojas NPC → fontes de itens. Pendências principais: coletar CPF/CNPJ para o Asaas, domínio verificado no Resend, registrar domínio de produção no reCAPTCHA, remover código legado do Banco Inter e limpar TODOs obsoletos de decodificação de `restrictClass` (que já foi implementada no backend).

---

## 1. Visão geral

- **Nome interno:** "Site Universe" / **Grand Fantasia Royal**.
- **Propósito:** portal oficial de um servidor privado de Grand Fantasia. Reúne autenticação, loja de Unicoins (moeda paga), Battle Pass, Daily Login, escala de recompensas cíclica, integração com as contas do jogo, ranking (Hall da Fama), painel admin somente-leitura e uma **Wiki (Codex)** pública com itens/skills/encantamentos/receitas extraídos dos arquivos `.ini` do cliente.
- **Público:** jogadores do servidor (loja, wiki, painel) + equipe administrativa (leitura).
- **Idioma:** pt-BR nativo (fontes de conteúdo, código e docs); frontend traduzido para en-US, es, fr.
- **Estrutura de repositório:** monorepo único.
  - Raiz — frontend React (`src/`), configs Vite/Tailwind/TS, `scripts/` de assets, `shared/` de metadados, `game-data/` de INIs e ícones, `docs/`.
  - `backend/` — API Fastify, Prisma, migrations, importadores.
- **Docs presentes:** `README.md` (manual longo), `AGENTS.md` (regras para agentes AI — regras de negócio congeladas), `backend/docs/dev-database-recovery.md`, `backend/docs/inter-pix.md`, `docs/references/*.png`.

---

## 2. Stack técnica

### Frontend (raiz)
- React **19.2.7**, react-dom, react-router-dom **7.16**, react-hook-form + `@hookform/resolvers`, `zod` **4.4**.
- Build: **Vite 8.0.16** + `@vitejs/plugin-react` 6; **TypeScript 6.0.3**; **TailwindCSS 3.4.17** + PostCSS/autoprefixer.
- Utilitário de assets: `pngjs` 7 (usado por `convert-dds-icons.mjs`).
- **Sem dev server proxy**, sem aliases. Porta padrão do Vite: **5173**.
- ⚠ `react-google-recaptcha` aparece apenas em `@types/` no `package.json` — o pacote de runtime não está declarado.

### Backend (`backend/`)
- Runtime **Node** (via `tsx` em dev, build TS→JS para prod).
- Framework web **Fastify 5.6.2**, com `@fastify/cookie`, `@fastify/cors`, `@fastify/helmet`, `@fastify/rate-limit`.
- ORM **Prisma 6.19** + `@prisma/client`.
- Banco: **PostgreSQL** (site) + acesso direto a `gf_ms`/`gf_ls`/`gf_gs` via `pg` **8.21**.
- Auth/cripto: **argon2 0.44** (argon2id), `validator`, `qrcode`.
- Agendamento: `node-cron`.
- E-mail: `resend` 6.12.
- Validação: `zod` 4.4.
- Porta padrão: **3333** (`PORT` no `.env`).

### Config
- `vite.config.ts` minimal (apenas plugin React).
- `tsconfig.json` (front): target ES2020, `moduleResolution: "Bundler"`, strict.
- `tailwind.config.js`: paleta royal via CSS vars (`--gfr-color-*`), breakpoints `mobile/tablet/laptop/desktop`, fontes `display/sans/decorative/mono`.
- `.env.example`: apenas o do backend (o front usa só `VITE_API_URL`).

### Ferramentas auxiliares
- **Nenhuma** ferramenta em Python, C++ ou Rust. Nenhum `.sln`, `.cpp`, `.dll`, `requirements.txt` no repo. Único processamento de assets é `scripts/convert-dds-icons.mjs` (puro Node).

---

## 3. Estrutura de pastas

```
grand-fantasia-royal/
├── AGENTS.md                    Regras pt-BR para agentes; negócio congelado
├── README.md                    Manual pt-BR de produto/ops
├── index.html                   Entrada do Vite
├── package.json                 Frontend (React 19, Vite 8)
├── vite.config.ts, tsconfig.json, tailwind.config.js, postcss.config.js
├── dist/                        Build frontend (versionado)
├── docs/references/             PNG de referência de UI
├── public/                      Estáticos servidos pelo Vite (ícones vão para cá)
├── scripts/
│   └── convert-dds-icons.mjs    Batch DDS→PNG (Node puro; DXT1/3/5 + uncompressed)
├── shared/
│   └── codex-item-metadata.json Fonte única: labels ItemType, escala ItemQuality,
│                                bitmask RestrictClass (lido por back e front)
├── game-data/
│   ├── icons/                   ~9200 .dds (ícones de itens do cliente)
│   └── ini/                     161 arquivos .ini + translations/{en,es,fr}/
│                                (C_Item, C_ItemMall, T_Item, T_ItemMall, C_Spell,
│                                 T_Spell, C_Enchant, T_Enchant, C_ElfCombine,
│                                 C_EquipSet, C_Store, C_FamilyTree, C_BeastsTower,
│                                 C_Activity, C_Festival, C_RankAward, C_StarReward,
│                                 C_MentorshipReward, C_ElfLottery, ...)
├── src/                         Frontend
│   ├── App.tsx, main.tsx
│   ├── components/{auth,dashboard,home,icons,landing,layout,navigation,ui}/
│   ├── features/{admin,auth,battle-pass,codex,daily-login,integrations,
│   │              rewards,store,user-panel}/
│   ├── pages/                   ~30 rotas (Landing, Login, Register, VerifyEmail,
│   │                            UserDashboard, UserStore, WikiRoyal[Item],
│   │                            HallDaFama, Admin*, etc.)
│   ├── routes/{AppRoutes,ProtectedRoute,PublicOnlyRoute,AdminRoute}.tsx
│   ├── i18n/locales/{pt-BR,en-US,es,fr}
│   ├── data/{classes,rewardTiers,siteLinks,storePackages}.ts
│   ├── services/{api,rankingApi}.ts
│   └── contexts/, layouts/, styles/, theme/, types/, utils/
└── backend/
    ├── package.json, tsconfig.json
    ├── dist/                    Compilado (versionado)
    ├── docs/{dev-database-recovery.md, inter-pix.md}
    ├── scripts/promote-admin.ts Única via oficial de conceder ADMIN
    ├── prisma/
    │   ├── schema.prisma        1041 linhas, ~40 models (PostgreSQL, UUIDs)
    │   ├── migrations/          33 migrations (2026-06-02 → 2026-07-24)
    │   └── scripts/             SQL ad-hoc (rename AP→Unicoin, ajustes de preço)
    └── src/
        ├── server.ts, app.ts    Bootstrap Fastify
        ├── config/, database/, middlewares/, types/, utils/
        ├── modules/             admin, auth, battle-pass, codex, daily-login,
        │                        dashboard, dev, email, game-account, game-delivery,
        │                        game-events, idempotency, integrations, orders,
        │                        payments, ranking, rewards, security, sessions,
        │                        store, users
        └── scripts/             Runners one-off (importadores + jobs)
```

---

## 4. Modelo de dados

### 4.1 Prisma — models principais (`backend/prisma/schema.prisma`, ~40 models)

Convenção: `String @id @default(uuid()) @db.Uuid`, tabelas `@@map("snake_case")`.

**Auth / usuários / segurança**
- **User** — `id, name, email(unique), emailNormalized(unique), passwordHash, role, status, emailVerifiedAt, failedLoginCount, lockedUntil, lastLoginAt, discordUserId(unique), discordUsername, discordGlobalName, discordAvatar, discordLinkedAt, createdAt, updatedAt`. Fan-out grande de relações.
- **Session** — `sessionTokenHash(unique), csrfTokenHash, ipHash, userAgentHash, createdAt, lastSeenAt, expiresAt, revokedAt, revokedReason`.
- **EmailVerificationToken** — `tokenHash, codeHash, expiresAt, usedAt, sentToEmail, requestIpHash, userAgentHash, codeAttemptCount`.
- **PasswordResetToken** — `tokenHash, expiresAt, usedAt, requestedIpHash`.
- **SecurityEvent** — `userId?, eventType, ipHash, userAgent, metadata Json`.
- **RecaptchaFallbackChallenge** — sem FK (pré-registro): `challengeTokenHash, codeHash, purpose, email, payload, score, status, expiresAt, attempts`.
- **AdminApiKey** — `label, keyHash(unique), keyPrefix, scope, lastUsedAt, revokedAt`.
- **AdminAuditLog** — `adminId?, action, targetType, targetId, metadata, ip, userAgent`.

**Loja / pedidos / pagamentos / carteira**
- **StorePackage** — `code(unique), name, upAmount, priceCents, currency("BRL"), isActive, displayOrder, metadata`.
- **Order** — `userId, orderNumber(unique), status, packageCode, packageName, amountCents, currency, rewardType, rewardAmount, paymentId(unique), paidAt, expiresAt, cancelledAt, metadata`.
- **Payment** — `orderId, userId, status, provider, providerPaymentId, providerTxid(unique), providerLocationId, providerEventId, pixCopyPaste, qrCodeData, expiresAt, amountCents, approvedAt, failedAt, refundedAt, rawProviderStatus, providerPayloadHash`. Índices únicos parciais: `payments_one_approved_per_order_key`, `payments_provider_provider_payment_id_key`.
- **WalletTransaction** — `type, status, amount, currencyType, orderId?, paymentId?, rewardDeliveryId(unique), sourceType, sourceId, idempotencyKey(unique), description, createdAt, postedAt, reversedAt`.
- **RewardDelivery** — `walletTransactionId(unique), status, rewardType, rewardAmount, gameUserId, gameDeliveryId, idempotencyKey(unique), attemptCount, maxAttempts=10, nextRetryAt, lockedAt, lockedBy, deliveredAt, failedAt, cancelledAt, lastError, gameResponseHash`.
- **IdempotencyKey** — `@@unique([scope,key]), userId?, requestMethod, requestPath, requestHash, status, responseStatus, responseBody, lockedUntil, expiresAt`.
- **PaymentAuditLog** — trilha completa (actor, evento, entidade, request, IP, UA, sucesso).

**Escala de recompensas**
- **RewardTier** — `code(unique), name, requiredUpTotal, boxGameItemId, displayOrder(unique), isActive`. IDs de caixa imutáveis: **60045..60050**.
- **RewardTierItem** — conteúdos declarativos do tier.
- **RewardTierOption** — opções alternativas por tier (`@@unique([rewardTierId, optionKey])`).
- **RewardOptionContent** — itens de cada opção.
- **UserRewardCycle** — `userId, cycleNumber, status, accumulatedUp, startedAt, completedAt, resetAt` (`@@unique([userId, cycleNumber])`). Meta 30000 AP, carry-over = max(accum − 30000, 0).
- **UserRewardCycleProgressEvent** — `walletTransactionId(unique), amountUp, sourceType, sourceId` (`@@unique([sourceType,sourceId])`).
- **UserRewardTierClaim** — `rewardTierId, rewardOptionKey, rewardBoxItemId?, status, claimedAt, deliveryStatus, rewardDeliveryId, idempotencyKey(unique)` (`@@unique([userRewardCycleId, rewardTierId])`).

**Daily Login** — `DailyLoginSeason`, `DailyLoginReward`, `DailyLoginCycle`, `DailyLoginClaim` (`gameDeliveryId unique`, `idempotencyKey unique`).

**Battle Pass** — `BattlePassSeason`, `BattlePassReward` (`@@unique([seasonId,level,track])`), `BattlePassProgress`, `BattlePassXpEvent` (`@@unique([seasonId,userId,source,sourceReference])`), `BattlePassEntitlement`, `BattlePassClaim` (`@@unique([userId,seasonId,level,track])`).

**Integração com o jogo**
- **GameAccount** — `userId, gameLogin(unique), gameAccountId, status, linkedAt, verifiedAt`.
- **GameDelivery** — `type, status, idempotencyKey(unique), orderId?, paymentId?, rewardDeliveryId?, rewardTierClaimId?, gfAccountName, apAmount, itemId Int, itemQuantity, point=0, attempts, maxAttempts=5, lastError, deliveredAt, lockedAt`.

**Codex (importado dos `.ini`)**
- **Item** — **PK Int** (id do jogo). `source ("item"|"itemmall"), iconName, nameRaw, name, description, itemType, equipType, restrictLevel, restrictClassRaw (hex string), itemQuality, str, con, intel(@map "int"), vol, dex, maxHp, maxMp, attack, physicoDefence, magicDamage, magicDefence, hitRate, dodgeRate, attackRange, attackSpeed, maxDurability, maxStack, sysPrice BigInt?, elfSkillId, rawFields Json`. Índices em `(source,name)`, `name`, `nameRaw`, `itemType`, `(source,itemType)`.
- **Spell** — `id, name, category, description`.
- **Enchant** — `id, name, effects Json (string[])`.
- **EquipSet + EquipSetItem** — refs frouxas (sem FK) para `Item`.
- **NpcStore + NpcStoreItem** — idem.
- **ItemSource** — `itemId, sourceType, sourceName, quantity, rawFields`.
- **CraftRecipe + CraftIngredient** — `outputItemId, goldCost, ingredients[]`.

**Ranking (Hall da Fama)**
- **RankingMonthlySnapshot** — `playerName, playerClass, joinCount, winCount, loseCount, mvpCount, snapshotMonth, snapshotYear`.
- **RankingMonthlyChampion** — `position, playerName, playerClass, points, winCount, loseCount, mvpCount, championMonth, championYear`.

### 4.2 Mapeamentos `.ini` (importadores em `backend/src/scripts/`)

**`C_Item.ini` + `C_ItemMall.ini`** — cabeçalho `|V.16|93|` (93 campos). Importer `import-items.ts` decodifica 28 índices:

```
FIELD = {
  id:0, iconFilename:1, modelFilename:3, name:9, itemType:10, equipType:11,
  restrictLevel:16, restrictClass:23, itemQuality:24, maxHp:29, maxMp:30,
  str:31, con:32, int:33, vol:34, dex:35, attackRange:38, attackSpeed:39,
  attack:40, physicoDefence:42, magicDamage:43, magicDefence:44,
  hitRate:45, dodgeRate:46, elfSkillId:72, maxDurability:80, maxStack:81,
  sysPrice:83, tip:92
}
```

Regras: campo vazio → `null` (não `0`), valores fora do range INT do PG → `null`, `sysPrice` parseado com BigInt, arquivo lido em `latin1`, registros multi-linha reunidos quando a próxima linha não começa com `\d+\|`, campo final preserva `|` extras. Traduções: `T_Item.ini`, `T_ItemMall.ini` fornecem `name` e `description` (concat de `[2..]` com `|`, trailing vazio removido). Os 93 campos limpos ficam em `items.raw_fields`.

**`T_Spell.ini`** — 3 campos: `id | name | (#N#...multi-linha)`. `category` = `#N#`, `description` = resto. (`import-spells.ts`.)

**`C_Enchant.ini` (`|V.10|63|`) + `T_Enchant.ini`** — `[0]=id, [5]=name, [62]=primeiro efeito`, linhas de continuação = efeitos extras; T-file idem em `[0..2]`. PT preferido; fallback en. (`import-enchants.ts`.)

**`C_ElfCombine.ini` (`|V.3|40|`)** — na prática combine de acompanhante Elf, não craft geral. `[0]=recipeId, [9]=goldCost, [10]=outputItemId, [11]=outputName, [12..]=trios (itemId, name, qty)`. Bloco `#:If_ElfMood ...` ignorado. Parsing para no primeiro trio inválido. (`import-craft.ts`.)

**`C_EquipSet.ini` (`|V.3|22|`)** — `[0]=setId, [1]=name, [4..22]=itemIds membros`. (`import-equip-sets.ts`.)

**`C_Store.ini` (`|V.2|182|`)** — `[0]=storeId, [2..]=trios (itemId,name,qty)`. (`import-npc-stores.ts`.)

**Fontes de itens** (`import-item-sources.ts`):

```
family_tree   C_FamilyTree.ini       |V.1|16| name=[5]; rewards [15] "id:qty;..."
beasts_tower  C_BeastsTower.ini      |V.1|7|  name=[2]; rewards [5] "id:qty;..."
activity      C_Activity.ini         |V.4|11| name=[2]; rewards [4] "id x qty;..."
festival      C_Festival.ini         |V.4|32| name=[1]; quads (id,name,qty,_) a partir de [9]
rank_award    C_RankAward.ini        |V.5|65| grupos (id,name,qty,_,_) a partir de [15]
star_reward   C_StarReward.ini       |V.1|8|  item=[5], qty=[7]
mentorship    C_MentorshipReward.ini |V.1|3|  item=[2]
lottery       C_ElfLottery.ini       |V.2|9|  prize=[4], qty=[5]
```

`C_DynamicEvent.ini` (refs indiretas via `RewardItems <groupId>`) e `C_DropItem.ini` (drops de monstros) intencionalmente fora de escopo.

### 4.3 Bitmasks / lookups decodificados

Fonte única: **`shared/codex-item-metadata.json`** consumido tanto pelo backend (`backend/src/modules/codex/item-metadata.ts` → `ITEM_TYPE_LABELS`, `ITEM_QUALITY_META`, `decodeRestrictClasses`, `getItemTypeLabel`, `getItemQualityMeta`) quanto pelo frontend (`src/features/codex/metadata/*`).

- **ItemType** (0–63): tabela completa em pt-BR (Desconhecido, Elmo, Peitoral, Calça, Luva, Botas, Capa, Espada, Montante, Maça, Machado, Arco, Cajado, Escudo, Berloque, ..., Kuso, Livro de Elfo I/II/III, Máquina, Canhão, Katana de Cristal, Lembrança, etc.). Desconhecidos exibidos como `"Tipo N"`.
- **ItemQuality** (raridade, 7 níveis com cores):
  ```
  1 Comum      #c6ccd6
  2 Incomum    #6fcf8a
  3 Raro       #6fd6e8
  4 Épico      #e08a3c
  5 Lendário   #c9a227
  6 Mítico     #a06cd5
  7 Único      #d3564f
  ```
- **RestrictClass** (bitmask, parseado com **BigInt** — os bits ultrapassam 32 bits). Bits mapeados vão de `0x1 Novato`, `0x2/0x4 Guerreiro`, `0x8 Berzeker`, `0x10 Paladino`, `0x20/0x40 Arqueiro`, `0x80 Ranger`, `0x100 Assassino`, ..., até `0x20000000000 Cavaleiro Sagrado` e além. Nomes duplicados (Guerreiro, Arqueiro, Sacerdote, Mago, Maquinista, Nômade) são variantes distintas do jogo — o decoder deduplica por nome. `0x80000000` deliberadamente não mapeado (silenciosamente ignorado).
- **IDs imutáveis** de caixa do Escala: `rank_1..rank_6 = 60045..60050`. Meta do ciclo: **30000 AP**, carry-over = `max(accumulated - 30000, 0)`.

---

## 5. Scripts e pipelines

### Raiz (`package.json`)
- `dev` — `vite` (porta 5173).
- `typecheck` — `tsc --noEmit`.
- `build` — `vite build`.
- `preview` — `vite preview`.
- `icons:convert` — executa `scripts/convert-dds-icons.mjs`. Flags: `--in` (default `game-data/icons`), `--out` (`public/icons`), `--limit`, `--force`, `--concurrency` (default 12). Pula PNGs existentes salvo `--force`. Falhas em `<out>/_failed.log`. Suporta uncompressed 8/16/24/32bpp + DXT1/DXT3/DXT5; BC7/DX10 são pulados.

### Backend (`backend/package.json`)
- `dev` — `tsx watch src/server.ts`.
- `build` — `tsc -p tsconfig.json`.
- `typecheck` / `start` / `test` (Node native test runner sobre `src/**/*.test.ts`).
- `admin:promote` — única forma sancionada de conceder role ADMIN (por e-mail).
- `prisma:generate | prisma:migrate | prisma:studio`.
- `daily-login:seed` — semeia uma season de Daily Login.
- `battle-pass:import-current-catalog` — importa rewards da season atual.
- `game-deliveries:process` — worker: retira `GameDelivery` pendentes e grava no jogo (só age com `GAME_DELIVERY_ENABLED=true`).
- `update-game-data` — **orquestrador** do pipeline (abaixo).
- `items:import`, `spells:import`, `enchants:import`, `craft:import`, `equip-sets:import`, `npc-stores:import`, `item-sources:import` — importadores dos `.ini`. Todos usam `INSERT ... ON CONFLICT DO UPDATE` — reexecução é segura.
- `db:backup:dev` — backup do DB de dev.
- `payments:inter:webhook` / `payments:inter:reconcile` — legado Banco Inter.

### Pipeline de atualização de dados do jogo (`backend/src/scripts/update-game-data.ts`)

Passo manual antes: colocar novos `.ini` em `game-data/ini/` e novos `.dds` em `game-data/icons/`. Cada etapa continua mesmo se a anterior falhar; sumário no fim; código de saída ≠ 0 se qualquer etapa falhou.

1. **Ícones** — `npm run icons:convert` (raiz) — decodifica `.dds` → `public/icons/*.png`.
2. **Itens** — `npm run items:import` (backend) — precisa dos ícones; deve rodar antes de craft/equip-sets/npc-stores/item-sources.
3. **Spells** — `npm run spells:import`.
4. **Encantamentos** — `npm run enchants:import`.
5. **Craft (ElfCombine)** — `npm run craft:import`.
6. **Conjuntos de equipamento** — `npm run equip-sets:import`.
7. **Lojas NPC** — `npm run npc-stores:import`.
8. **Fontes de itens** — `npm run item-sources:import`.

### SQL ad-hoc (`backend/prisma/scripts/`)
- `rename-packages-ap-to-unicoin.sql` — rótulos "AP" → "Unicoin" (coluna interna `up_amount` mantida por compat).
- `update-cheapest-package.sql`, `update-package-values-20260619.sql` — ajustes de preço.
- `verify-feedback-orders.sql` — verificação.

### Bugs conhecidos / TODOs no código
- `backend/src/scripts/import-items.ts:308` — comentário obsoleto dizendo que `restrictClass` **não** foi decodificado ("Phase 4 TODO"). Já foi decodificado em `codex/item-metadata.ts`.
- `src/pages/WikiRoyalItem.tsx:299` — TODO igualmente obsoleto para exibir classes decodificadas.
- `react-google-recaptcha` como runtime dep faltando no `package.json` do front.
- `dist/` versionado tanto no front quanto no backend (potencial ruído em merges).
- `game-data/ini/vssver2.scc` — resíduo de SourceSafe do cliente.

---

## 6. Ferramentas de proteção de assets

**Não aplicável — não encontrado no repositório.**

Não há packer/unpacker, wrap/unwrap, DLL/hook C++, binary patcher, script de criptografia de assets, `.sln`, `.cpp`, `.dll`, `requirements.txt` ou código Python/Rust. O único processamento de assets é o decodificador **puro em Node** `scripts/convert-dds-icons.mjs`, que apenas converte ícones `.dds` do cliente em PNG (sem chaves, sem criptografia).

---

## 7. Estado atual do projeto

**Funcionando e considerado congelado (per `AGENTS.md`):**
- Autenticação completa (login, registro, verificação por código de 6 dígitos via Resend, recuperação/reset, argon2id, sessão opaca httpOnly, CSRF, lockout por conta, reCAPTCHA v3 + fallback por e-mail).
- Painel do usuário, saldo Unicoin, histórico de pedidos.
- Loja de pacotes + Asaas Pix + webhook idempotente + aprovação em transação com `SELECT ... FOR UPDATE` e índices únicos parciais.
- Escala de recompensas (ciclos, ranks 1–6, carry-over, claim única por tier).
- Integração com `gf_ms`/`gf_ls`: criação automática de conta de jogo no registro, sync bidirecional de senha (Argon2id site ↔ MD5 jogo, serializado por advisory lock).
- Painel admin **somente-leitura** (Users, Orders, GameDeliveries, AuditLogs, RankingChampions).
- Ranking / Hall da Fama (snapshot mensal via `POST /api/admin/ranking/snapshot`, autenticado por API key; cron externo).
- Codex/Wiki Royal (import de itens, ItemType/Quality/RestrictClass decodificados, ícones convertidos).
- Battle Pass e Daily Login (catálogo + progresso + claim).
- Discord OAuth link.
- i18n pt-BR, en-US, es, fr.
- Rate limits em todos os endpoints sensíveis.
- CSP estrita via helmet (`default-src 'none'`, `frame-ancestors 'none'`).

**Pela metade / não testado / riscos:**
- **Banco Inter** — código, docs, env vars e scripts ainda presentes, mas fora da política (Asaas é o único aceito). Candidato a remoção.
- **CPF/CNPJ** não coletado em registro/checkout — bloqueia criação de customer no Asaas em produção (`payerCpfCnpj` já existe no input, form não alimenta).
- **Resend** ainda em `onboarding@resend.dev` (falta domínio próprio verificado).
- **reCAPTCHA** — domínio de produção ainda não registrado.
- **`GAME_DELIVERY_ENABLED=false`** em staging: entregas ficam em fila e não escrevem no jogo.
- **RestrictClass no front** — backend já decodifica, front ainda tem TODO obsoleto.
- **Bit `0x80000000`** de `RestrictClass` — desconhecido, ignorado silenciosamente.
- **`C_DynamicEvent.ini` e `C_DropItem.ini`** — não importados; drops de monstros ausentes.
- **`dist/` versionado** em ambos os subprojetos.

Não há dependência de Windows/Visual Studio nem código C++ nativo. Nenhum arquivo original apagado detectado.

---

## 8. Convenções e decisões de arquitetura

- **Idioma:** todo conteúdo, comentários e docs em pt-BR. `AGENTS.md` obriga respostas de agentes em pt-BR.
- **DB naming:** modelos Prisma em PascalCase, tabelas/colunas em `snake_case` via `@map`/`@@map`. UUIDs em toda entidade do site (`@db.Uuid`); entidades importadas do jogo (`Item`, `Spell`, `Enchant`, `EquipSet`, `NpcStore`, `CraftRecipe`) usam o Int id do jogo.
- **Nomes legados preservados por compat de schema:** `up_amount`, `required_up_total`, `accumulated_up`, `reward_amount`, `pvalues`, "AP". UI pública mostra **Unicoin**. Documentado no README.
- **Idempotência forte:** toda escrita com efeito externo carrega `idempotencyKey`. Índices únicos parciais garantem "um X por Y" (ex.: `payments_one_approved_per_order_key`, `wallet_transactions_credit_purchase_payment_key`).
- **Transações financeiras:** sempre em `prisma.$transaction` único com `SELECT ... FOR UPDATE` (`approvePaymentFromVerifiedWebhook`, `claimTier`).
- **Autoridade sempre no backend:** decisões de segurança, pagamento e recompensa nunca no front; `userId` derivado exclusivamente da sessão validada.
- **Senhas:** Argon2id no site + MD5 replicado no jogo para compat GF. Advisory lock por userId serializa mudanças concorrentes.
- **Valores desconhecidos nos importadores:** campo vazio → `null` (nunca `0`); fora do range INT do PG → `null` (raw preservado em `raw_fields`). `restrictClassRaw` guardado como hex string.
- **UI para desconhecidos:** `getItemTypeLabel` devolve `"Tipo N"`; `decodeRestrictClasses` deduplica e ignora bits desconhecidos.
- **Organização backend:** `modules/<domínio>/<domínio>.{routes,controller,service}.ts`; concerns globais em `middlewares/`. Metadados compartilhados lidos de `shared/codex-item-metadata.json` via fs em runtime.
- **Organização frontend:** `pages/` para rotas, `features/<domínio>/{components,services,types,metadata}/`, `routes/*` para guards (`ProtectedRoute`, `PublicOnlyRoute`, `AdminRoute`), `data/` para tabelas estáticas (classes, storePackages, rewardTiers, siteLinks).
- **Snapshot de ranking:** não é mais agendado automaticamente — gatilho externo via API key.
- **`shared/`:** fora do `rootDir` do backend de propósito — leitura em runtime.

---

## 9. Próximos passos

**Pendências oficiais (`AGENTS.md`):**
- Coletar CPF/CNPJ do usuário para criação de customer no Asaas (`payerCpfCnpj` já existe em `CreatePixPaymentInput`; falta alimentar no form).
- Configurar domínio verificado no Resend (`EMAIL_FROM` próprio).
- Registrar domínio de produção no Google reCAPTCHA.

**Do README:**
- Roteiro manual de verificação de idempotência/concorrência no reward cycle.
- Tratamento quando `box_game_item_id` de um tier está vazio ("Recompensa indisponível no momento") — depende de configuração externa.

**Limpeza técnica sugerida:**
- Remover TODOs obsoletos de `restrictClass` em `backend/src/scripts/import-items.ts:308` e `src/pages/WikiRoyalItem.tsx:299` (já decodificado).
- Decidir sobre o legado do Banco Inter: remover ou marcar explicitamente como deprecated (`inter-webhook.routes.ts`, `configure-inter-webhook.ts`, `reconcile-inter-payments.ts`, `INTER_*` env vars, `backend/docs/inter-pix.md`).
- Adicionar `react-google-recaptcha` como runtime dep ou remover se de fato não é usado.
- Considerar remover `dist/` do controle de versão em frontend e backend.
- Remover `game-data/ini/vssver2.scc` (resíduo SourceSafe).
- Avaliar importar `C_DynamicEvent.ini` (refs indiretas) e/ou `C_DropItem.ini` se drops de monstro forem escopo futuro.
