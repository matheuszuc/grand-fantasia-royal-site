# Auditoria de Resíduo "Universe" — Grand Fantasia Royal

**Data:** 2026-08-01
**Tipo:** Investigação e relatório apenas — nenhum arquivo foi alterado, deletado ou commitado.
**Branch analisada:** `passe-de-batalha`

---

## Correção importante à premissa

A premissa da tarefa era que este repositório teria sido clonado de um projeto genérico e não relacionado chamado "Universe". **Essa premissa não se confirmou.** Toda ocorrência do termo "Universe" encontrada no código é o **codinome interno do próprio GF Royal**, documentado explicitamente:

- `PROJECT_CONTEXT.md:1` — `# PROJECT_CONTEXT.md — Grand Fantasia Royal / Site Universe`
- `PROJECT_CONTEXT.md:11` — `**Nome interno:** "Site Universe" / **Grand Fantasia Royal**.`
- `AGENTS.md:1,3,5` — `# Instruções para agentes de IA — Site Universe`; `Este projeto é o Site Universe...`

Não há uma segunda base de código detectável dentro deste repositório. Isso muda o objetivo prático da auditoria: não existe "gordura de outro projeto" para cortar por herança de clone — o que existe são itens **pontuais** de nomenclatura legada, dependências órfãs específicas e débito de repositório, listados abaixo.

---

## 1. Referências literais a "Universe"

| Arquivo:linha | Conteúdo | Natureza |
|---|---|---|
| `backend/.env.example:8` | `SESSION_COOKIE_NAME=site_universe_session` | Nome do cookie de sessão em produção |
| `backend/src/config/env.ts:18` | `SESSION_COOKIE_NAME: z.string().min(1).default("site_universe_session")` | Default do schema de env |
| `PROJECT_CONTEXT.md:1,11` | Título e "nome interno" do projeto | Documentação |
| `AGENTS.md:1,3,5` | Título e texto introdutório | Documentação |
| `README.md:30,37,204,212,257,265` | `EMAIL_FROM="Site Universe <onboarding@resend.dev>"` (exemplos) e referências de nome | Documentação/exemplos |
| `ROYAL_BACKEND_TOOL_ENDPOINT_AUDIT.md:5` | `O Universe nao foi alterado.` | Refere-se a uma ferramenta **externa** ao repo chamada "Universe" (não é código deste projeto) |

Nenhuma ocorrência em: nomes de tabela/coluna do Prisma, nomes de rota, nomes de componente, nomes de pacote em `package.json`.

**Confiança: alta** — é branding/nomenclatura interna intencional, não resíduo de migração.

**Recomendação:** se o nome "Site Universe" (cookie `site_universe_session`, remetente de e-mail em exemplos de doc) é indesejado, é uma tarefa de **rename**, não de remoção de resíduo. Baixo risco, mas trocar `SESSION_COOKIE_NAME` invalida sessões ativas em produção no deploy — avisar usuários/fazer em janela de baixo tráfego se decidir prosseguir.

---

## 2. Rotas e endpoints do backend

Lido `backend/src/app.ts` por completo. Todos os grupos de rota registrados mapeiam para um domínio reconhecível do GF Royal:

| Grupo de rota | Domínio | Observação |
|---|---|---|
| `authRoutes` | Autenticação | Core |
| `adminRoutes` / `adminDashboardRoutes` | Painel admin | Core |
| `storeRoutes` (`/api/store`) | Loja Unicoin | Core |
| `rewardsRoutes` / `adminRewardsRoutes` | Escala de Recompensas cíclica | Core |
| `dailyLoginRoutes` | Login diário | Core |
| `battlePassRoutes` / `adminBattlePassRoutes` / `missionWebhookRoutes` | Passe de Batalha | Core |
| `discordIntegrationRoutes` | OAuth Discord | Core |
| `rankingRoutes` / `adminRankingRoutes` | Hall da Fama | Core |
| `codexRoutes` | Wiki Royal | Core |
| `ordersRoutes` | Pedidos/pagamentos | Core |
| `asaasWebhookRoutes` / `interWebhookRoutes` | Webhooks Pix (Asaas/Inter) | Core |
| `devPaymentsRoutes` | Simulador de pagamento dev-only (gated por `isPaymentSimulatorEnabled`) | Core, mas só ativo em dev |
| `lifeAdminFinanceRoutes` (`/internal/life-admin/finance/*`) | Painel financeiro interno consumido por ferramenta externa "Life Admin Tool" | Ver nota abaixo |

**Nenhum grupo de rota genérico/e-commerce não relacionado foi encontrado** (sem `cart`, `products`, `categories`, `shipping`, `reviews`, `subscriptions` genéricas, `blog`, `newsletter`).

**Confiança: alta** — o backend é estreitamente escopado para GF Royal. Não há resíduo de rotas de outro domínio de negócio.

**Nota separada (não é resíduo "Universe", mas achado relevante):** o arquivo já existente `ROYAL_BACKEND_TOOL_ENDPOINT_AUDIT.md` (auditoria anterior, datada de 2026-07-30) documenta que vários endpoints `/admin/game/*` (`adjust-prestige`, `ban`, `inventory`, `item-holdings`, `gold-ranking`, `prestige-types`) e `/admin/security/daily-report`, `/internal/life-admin/finance/gateway-health` são referenciados por uma ferramenta externa mas **não estão implementados no backend atual** ("Nao encontrado"). Isso não é código morto para remover — é o oposto: contratos que uma ferramenta externa espera e que não existem. Já sinalizado como `NEEDS_REVIEW`/`DEPRECATE_FOR_DIRECT_DB` nesse documento; recomendo revisar aquele relatório separadamente.

---

## 3. Models do Prisma (`schema.prisma`)

28 models no schema. Verificação de uso via `prisma.<model>` (camelCase) no código:

- Spot-check dos models de dados de jogo/importação (mais prováveis candidatos a resíduo): `Item`, `Spell`, `Enchant`, `EquipSet`, `NpcStore`, `CraftRecipe`, `ItemSource`, `ArenaWinBaseline`, `RankingMonthlySnapshot`, `RankingMonthlyChampion` — **todos** referenciados ativamente em serviços (`arena-wins.service.ts`, `admin.controller.ts`, `ranking.service.ts`, `ranking-cron.service.ts`) e nos scripts `import-*.ts`.
- Nenhum model órfão foi identificado nesta passagem.
- Todos os nomes/campos fazem sentido para o domínio (itens/spells/enchants/craft importados de `.ini` do cliente do jogo, pedidos/pagamentos/carteira Unicoin, Passe de Batalha, login diário, tiers de recompensa, snapshots de ranking, vínculo de conta de jogo).

**Confiança: baixa** de que exista algum model não utilizado — nenhum suspeito surgiu, mas nem todos os 28 models tiveram confirmação individual explícita nesta passagem (apenas os 10 mais prováveis de serem resíduo de import).

**Recomendação:** manter todos. Se quiser certeza de 100%, rodar uma verificação individual dos 18 models restantes (`grep -r "prisma\.<nomeCamelCase>" backend/src`) antes de qualquer remoção — mas nada aqui aponta para necessidade disso.

---

## 4. Dependências (`package.json`)

### Backend (`backend/package.json`) — via `npx depcheck`
```
"dependencies": [],
"devDependencies": []
```
**Zero dependências não utilizadas.** Todas as libs (`@fastify/*`, `@prisma/client`, `argon2`, `dotenv`, `fastify`, `node-cron`, `pg`, `qrcode`, `resend`, `validator`, `zod`) têm uso confirmado em arquivos específicos do código.

### Frontend (`package.json` raiz) — via `npx depcheck`
```json
{
  "dependencies": ["@types/react-google-recaptcha"],
  "devDependencies": ["autoprefixer", "postcss", "tailwindcss"]
}
```

- **`@types/react-google-recaptcha`**: confirmado — não há import de `react-google-recaptcha` em lugar nenhum de `src/`. O reCAPTCHA real é implementado à mão via script tag v3 (`src/components/auth/recaptchaV3.ts`), consistindo com o gap já documentado em `PROJECT_CONTEXT.md:29`. **Confiança: alta que é resíduo removível.** Recomendação: **remover** `@types/react-google-recaptcha` do `package.json` (dependência de tipos para um pacote que nunca foi instalado/usado em runtime).
- **`autoprefixer`, `postcss`, `tailwindcss`**: falso positivo típico do depcheck — essas ferramentas são consumidas via `tailwind.config.*`/`postcss.config.*` e pelo próprio Vite/Tailwind pipeline, não por `import` direto no código-fonte. **Confiança: alta de que são falsos positivos.** Recomendação: **manter** (não remover — o projeto usa Tailwind, confirmado por classes utilitárias em todo `src/`).

---

## 5. Variáveis de ambiente

### `backend/.env.example` (197 linhas, lido por completo)
Todas as variáveis documentadas mapeiam para domínios GF Royal reconhecíveis: sessão/cookies, Discord OAuth, e-mail transacional (Resend), rate limiting, reCAPTCHA v3 + fallback por e-mail, bancos do jogo (`GF_DB_*`, `gf_ms`/`gf_ls`/`gf_gs`), Passe de Batalha (webhook + cron de Arena), Wiki Royal (`.ini` paths), simulador de pagamento dev, Asaas/Inter (Pix), ferramentas admin de Escala de Recompensas, relatório diário de segurança. **Nenhuma variável de propósito desconhecido ou de domínio alheio.**

### Variáveis usadas mas **não documentadas** em `.env.example`
Nos scripts de importação de dados do jogo (`backend/src/scripts/import-*.ts`), há variáveis lidas via `process.env.X` diretamente (fora do schema Zod de `env.ts`) que **não aparecem** em `.env.example`:

| Variável | Arquivo:linha | Propósito inferido |
|---|---|---|
| `CENCHANT_PATH` | `backend/src/scripts/import-enchants.ts:202` | Caminho do `.ini` de encantamentos (client) |
| `TENCHANT_PATH` | `backend/src/scripts/import-enchants.ts:203` | Caminho do `.ini` de encantamentos (texto/tradução) |
| `ELFCOMBINE_PATH` | `backend/src/scripts/import-craft.ts:186` | Caminho do `.ini` de receitas de craft |
| `EQUIPSET_PATH` | `backend/src/scripts/import-equip-sets.ts:136` | Caminho do `.ini` de sets de equipamento |
| `TSPELL_PATH` | `backend/src/scripts/import-spells.ts:160` | Caminho do `.ini` de spells |
| `STORE_PATH` | `backend/src/scripts/import-npc-stores.ts:134` | Caminho do `.ini` de lojas NPC |

Todas seguem o mesmo padrão de `CITEM_PATH`/`TITEM_PATH`/etc, que **estão** documentadas em `.env.example:120-123`. **Confiança: alta de que não são resíduo** — são variáveis legítimas para scripts de importação de dados do jogo, apenas esquecidas na documentação do `.env.example`. **Recomendação: investigar mais / corrigir** — adicionar essas 6 variáveis ao `.env.example` (débito de documentação, não resíduo a remover).

Nenhuma variável declarada em `.env.example` ficou sem uso correspondente no código (todas as ~60 chaves do arquivo têm leitura em `env.ts` ou nos módulos).

---

## 6. Arquivos e pastas órfãos

Verificação parcial dado o escopo:

- **`dist/` e `backend/dist/` commitados no repositório**: build output (arquivos com hash, ex. `AdminAuditLogs-Cz5PED5p.js`) parece estar versionado junto do código-fonte. Isso não é resíduo do "Universe", mas é débito de higiene de repositório — build artifacts normalmente não deveriam ser commitados. **Recomendação: investigar mais** (confirmar se é intencional para deploy sem CI de build, ou se deveria estar em `.gitignore`).
- Testes órfãos, módulos nunca importados, e assets não referenciados **não foram checados exaustivamente** nesta auditoria — item que requer uma passagem dedicada (ex.: comparar cada arquivo em `public/icons/`, `src/assets/` contra grep de uso no código, e cada `*.test.ts` contra a existência do arquivo-fonte correspondente). **Não tenho certeza suficiente para listar candidatos aqui — recomendo uma auditoria de follow-up focada só neste item antes de qualquer remoção de assets.**

---

## 7. Convenções de nomenclatura — duas "vozes"?

**Não foram observados sinais de duas vozes distintas** sugerindo enxerto de outra base de código. O repositório inteiro — comentários do Prisma schema, `AGENTS.md`, `PROJECT_CONTEXT.md`, nomes de cookie, nomes de módulo — está em pt-BR consistente, com convenção `snake_case` no banco e `camelCase`/`PascalCase` em TS de forma uniforme, e vocabulário de domínio GF Royal consistente em todo o código (Unicoin, Passe de Batalha, gf_ms/gf_ls/gf_gs, escala de recompensas). "Universe" é simplesmente o nome de trabalho interno anterior ao branding final "Grand Fantasia Royal".

---

## Resumo executivo

**Estimativa de "quanto do projeto é resíduo do projeto de origem": próximo de zero.** A premissa de que este repo foi clonado de um projeto "Universe" não relacionado não se confirmou — não há evidência de uma segunda base de código dentro deste repositório. "Universe" é o codinome interno do próprio GF Royal.

O que a auditoria de fato encontrou, e que vale ação:

1. **Remover** (baixo risco, alta confiança): `@types/react-google-recaptcha` do `package.json` raiz — tipos para um pacote nunca usado em runtime.
2. **Manter** (falso positivo do depcheck): `autoprefixer`, `postcss`, `tailwindcss` — usados via config, não via import direto.
3. **Corrigir documentação** (não é remoção): adicionar `CENCHANT_PATH`, `TENCHANT_PATH`, `ELFCOMBINE_PATH`, `EQUIPSET_PATH`, `TSPELL_PATH`, `STORE_PATH` ao `backend/.env.example`.
4. **Decisão de branding, não de limpeza**: se "Site Universe" (cookie de sessão, textos de doc/exemplo) deve ser renomeado para "Grand Fantasia Royal" de forma consistente — isso é opcional e de baixo risco técnico, mas invalida sessões ativas se o nome do cookie mudar em produção.
5. **Investigar mais, sem dados suficientes ainda**: `dist/`/`backend/dist/` commitados no repo (possível debito de higiene); arquivos/assets órfãos (item 6 não foi auditado exaustivamente).

**Uma limpeza incremental é totalmente viável** — não há entrelaçamento profundo com um projeto de origem que justifique reconsiderar uma reescrita do zero. Os achados são pontuais, de baixo risco, e a base de código é coesa e propositalmente escopada para o domínio de um servidor privado de Grand Fantasia. **Não há motivo, com base nesta auditoria, para cogitar reescrever o projeto.**

### Gaps desta auditoria (marcados honestamente como incertos)
- Verificação individual de uso dos 18 models do Prisma não cobertos pelo spot-check do item 3.
- Auditoria completa de arquivos/assets órfãos (item 6) — feita apenas parcialmente.
- Não foi confirmado se `dist/`/`backend/dist/` commitados são intencionais (ex. deploy sem build step) ou esquecimento.
