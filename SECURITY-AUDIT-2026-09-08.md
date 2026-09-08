# Auditoria de Segurança — grand-fantasia-royal-site

Data: 2026-09-08 · Branch: `codex/wiki-public-visibility`
Método: 5 auditorias paralelas (red-team ofensivo, cybersecurity defensivo, segredos/supply-chain, frontend/controle de acesso, camada de dados/lógica de negócio).

## Resumo

Nenhum bypass de autenticação, escalação de privilégio, IDOR, SQL injection, XSS ou forja de webhook explorável foi encontrado. Nenhum segredo foi commitado no git. As falhas abaixo são reais, mas de severidade Alta para baixo.

## ALTA

**1. Sessões não revogadas na troca de senha** — `backend/src/modules/auth/auth.service.ts:645-664`
`changePassword` delega ao `passwordSynchronizationService` e nunca revoga sessões (o reset em `:631` revoga corretamente). A mensagem de sucesso diz "Faça login novamente", mas isso não acontece. Cookie roubado sobrevive à troca de senha — a ação padrão de contenção falha.
Fix: chamar `sessionsService.revokeActiveSessionsForUser(userId, "password_change")` após o sync.

**2. Dependência vulnerável: `deepmerge-ts <8`** (GHSA-ggr8-5vv4-36mx, 3 high) — `backend/package.json`
Via `prisma` → `@prisma/config`. Exaustão de stack em grafos recursivos.
Fix: `overrides` com `"deepmerge-ts": "^8.0.0"`, ao lado do override `fast-uri` existente.

## MÉDIA

**3. `requireWikiAccess` ignora o escopo da chave admin** — `backend/src/middlewares/require-wiki-access.ts:11-17`
Confirmado por 2 agentes independentes. Só valida role ADMIN + chave ativa, sem comparar `key.scope` (ao contrário de `require-admin-api-key.ts:27`). Uma chave de escopo estreito (ex.: `invitations_read`) lê todo o catálogo com `WIKI_PUBLIC_ENABLED=false`. Ainda define `request.adminActor` numa rota de leitura.
Fix: usar `requireAdminApiKey("wiki_read")`.

**4. Rate limit em memória é evadível por evicção** — `backend/src/modules/security/rate-limit.ts:86-156`
`Map` de processo com `MAX_BUCKETS=10_000`, evicção por ordem de inserção. Bucket já bloqueado retorna cedo (`:147-149`) sem reinserir, então é sempre o mais antigo e o primeiro a ser removido. Flood de chaves únicas (`login:email:*`, `register:ip:*`) reseta o contador do alvo. Também: N instâncias = N× cada limite.
Fix: Redis, ou evictar por `resetAt` e reinserir no caminho bloqueado.

**5. `requireAllowedOrigin` é no-op fora de produção** — `backend/src/middlewares/origin-check.ts:19-21`
Staging com `NODE_ENV != production` fica sem verificação de origem. Além disso valida só `FRONTEND_URL`, ignorando as demais entradas de `CORS_ORIGIN` (`config/cors.ts:16`) — divergência que convida a afrouxar um dos lados.
Fix: reusar `isAllowedOrigin` e condicionar o bypass a `isDevelopment`.

**6. Query de finanças sem LIMIT** — `backend/src/modules/dashboard/finance.service.ts:375-407`
`fetchFinancePayments` carrega toda a tabela de payments em memória; `getTransactions` pagina só em JS e `from`/`to` vêm da query string (`parseFinanceQuery:584-586`). `?from=2000-01-01&to=2100-01-01` repetido = exaustão de heap.
Fix: LIMIT/OFFSET ou keyset no SQL, agregados em SQL para summary/sources.

**7. Sem timeout de inatividade nem rotação de sessão** — `sessions.service.ts:22-42`, `env.ts:96`
`touch()` só atualiza `lastSeenAt`; expira só no absoluto (7 dias / 12h). `SINGLE_ACTIVE_SESSION` default `false`. Cookie vazado vale a janela inteira.
Fix: cutoff por `lastSeenAt` em `sessions.repository.ts:13` e rotação do token em eventos sensíveis.

**8. Token CSRF sem rotação nem expiração** — `require-csrf.ts:30`, `csrf.service.ts:17,80-86`
Hash único por sessão, sem expiry. Comparação com `===` em vez de `timingSafeEqual` (inconsistente com `oauth-state.ts:15` e `mission-webhook.service.ts:14`).
Fix: `timingSafeEqual` e rotacionar na troca de senha/re-auth.

**9. `RESEND_API_KEY` inválido** — `backend/.env`
Valor é `onboarding@resend.dev` (um e-mail, não uma chave). Envio de e-mail falha silenciosamente / cai no provider de console.

**10. Config de produção** — `backend/.env`
`ALLOW_PAYMENT_SIMULATOR=true` e `NODE_ENV=development`. Ok localmente; confirmar que o env implantado NÃO herda isso. O código já bloqueia o simulador em produção (`env.ts:229`, `app.ts:161`).

**11. Chave HMAC de eventos de segurança cai para `DATABASE_URL`** — `security-events.service.ts:33`
Só fora de produção (`env.ts:239` protege prod), mas deriva hash de uma string com credencial. Pseudonimização fraca se algum ambiente não-prod tocar e-mails reais.

## BAIXA

12. **Codex: OFFSET ilimitado e lista `itemType` sem cap** — `codex.controller.ts:19-45`, `codex.service.ts:459-484`. `limit` tem cap 120 mas `page` só é checado `> 0` (`?page=50000000` força full scan); `itemType` vira `IN(...)` sem limite; `search` sempre `ILIKE '%…%'`. Público quando `WIKI_PUBLIC_ENABLED`.
13. **Webhook de missão com dedup controlado pelo chamador** — `mission-webhook.service.ts:88-95`. `sourceReference` usa `serverTimestamp` do corpo; quem tiver o segredo cunha XP ilimitado variando o timestamp (limitado só pelo cap de temporada). Fix: janela de ±10 min e rate limit por conta/missão.
14. **Reconciliação de arena-wins sem transação** — `arena-wins.service.ts:124-190`. Read-modify-write sem `FOR UPDATE`; XP duplicado é impossível pelo unique, mas `blocksGranted` e contadores podem divergir.
15. **POSTs de registro Discord sem CSRF** — `discord.routes.ts:27-35` (`/register/connect`, `/register/complete`) só têm `requireAllowedOrigin`, ao contrário dos irmãos em `:17-19` e `:37-40`. Cliente combina (`discordIntegrationApi.ts:63,70`).
16. **`GET /auth/me` sem preHandlers** — `auth.routes.ts:114`. Única rota sem origin check nem rate limit; leitura autenticada por cookie, protegida por CORS.
17. **Verificador Argon2 + e-mail em JSON não cifrado** — `schema.prisma:1096-1113` (`RecaptchaFallbackChallenge.payload`), escrito em `auth.service.ts:301-315`. Diferente de `PendingGameAccount.encryptedPasswordHash`. Fix: reusar `pending-game-account-crypto.ts`.
18. **Auto-indicação no programa de convites** — `invitations.service.ts` / `auth.service.ts:264`. Nada impede `inviterUserId === invitedUserId`. Custo de abuso alto (5 dias de atividade real).
19. **Interpolação sem encode em caminho de imagem** — `src/features/codex/components/CodexItemIcon.tsx:44`. `iconName` vem da API para `/icons/${iconName}.${ext}`. Não é XSS. Fix: `encodeURIComponent`.
20. **Listagens admin sem `take`** — `invitations.service.ts:161-176`, `arena-wins.service.ts:49`. Escalabilidade.
21. **CSP com `style-src 'unsafe-inline'`** — `public/_headers:2`. Único ponto fraco de uma CSP no geral estrita.
22. **Teste de headers só verifica presença** — `scripts/security-static-headers.test.mjs:7-13`. Uma CSP degradada para `default-src *` passaria. Fix: assertar diretivas e piso de `max-age` do HSTS.
23. **Parâmetros Argon2id no mínimo da OWASP** — `password.service.ts:10-15` (m=19456, t=2, p=1). Aceitável; subir `memoryCost` para 47104 se o orçamento de latência permitir.
24. **`.gitignore` raiz corrompido** — cauda em UTF-16LE com bytes NUL após a seção ASCII. As regras de `.env` ainda funcionam, mas é uma armadilha. Reescrever em UTF-8/LF.
25. **Sem CI e sem varredura automática de segredos** — `.github/workflows` ausente. Adicionar gitleaks/trufflehog antes de qualquer abertura do repositório.
26. **`connect-src 'self'` na CSP não lista a origem da API** — `public/_headers`. Só funciona se a API for same-origin em produção; documentar.

## Verificado e correto

- **Segredos**: nenhum `.env` jamais commitado (`git log --all --diff-filter=A` confirma); todos ignorados; nenhuma credencial hardcoded no código; bundle `dist/` só expõe a site key pública do reCAPTCHA; logs e `data/` do bot sem dados sensíveis.
- **SQL**: todo `$queryRaw` usa template tagueado/`Prisma.sql` com bind; `Prisma.raw` só com literais fixos; `$executeRawUnsafe` só em importadores offline; acesso ao game DB via `pg` totalmente parametrizado.
- **IDOR**: nenhuma rota confia em `userId` do corpo/param; ator sempre resolvido pelo cookie; preços vêm do `storePackage`; schemas `.strict()`.
- **Webhooks**: Woovi verifica RSA-SHA256 sobre o corpo bruto antes do parse, com match de valor/txid/moeda e idempotência em DB; mission e discord-content usam `timingSafeEqual` e falham fechado (503) sem segredo.
- **Auth**: tokens opacos de 32 bytes guardados como SHA-256; reset consome o token dentro da transação com revogação de sessões; custo Argon2 pago em contas inexistentes (anti-enumeração); respostas genéricas.
- **Economia**: claims sob `SELECT ... FOR UPDATE` em transação + uniques compostos; P2002 tratado como "já resgatado"; idempotency key ligada ao `userId`.
- **Frontend**: zero sinks de XSS; react-markdown sem `rehype-raw`; nenhum token em localStorage (só idioma); sem source maps em `dist`; `vite.config.ts` sem proxy/exposição.
- **Proxy confiável**: CIDRs da Cloudflare fixos, nunca `trustProxy: true`; XFF ignorado de peers não-Cloudflare (teste comprova).
- **Error handler** não vaza stack trace; nenhum log de senha/token encontrado.

---

# Remediação — branch `codex/security-audit-2026-09-08`

Suítes ao final: backend 282/282, frontend 40/40, bot 20/20 — todas com exit 0 e término próprio. `npm audit --omit=dev` no backend: 0 vulnerabilidades (eram 3 high).

## ALTA

| # | Status | O que foi feito |
|---|---|---|
| 1 | **Falso positivo — comportamento já correto, agora coberto por teste** | `changePassword` chama `synchronize()` **sem** `siteMutation`; o ramo padrão desse método já executa `session.updateMany` com `revokedReason: "password_change"` sobre todas as sessões ativas — nos dois caminhos (conta vinculada e conta pendente). Nenhuma mudança de código era necessária. Teste de regressão adicionado travando o `where`, o `revokedReason` e a contagem retornada. |
| 2 | Corrigido | Override `"deepmerge-ts": "^8.0.0"` em `backend/package.json`, ao lado de `fast-uri`. Lockfile atualizado (resolve 8.0.2). |

## MÉDIA

| # | Status | O que foi feito |
|---|---|---|
| 3 | Corrigido | Escopo `wiki_read` adicionado ao enum de escopos administrativos; `requireWikiAccess` passou a exigir `scope === "*"` ou `scope === "wiki_read"`. **Não** foi trocado por `requireAdminApiKey` porque a rota tem duas propriedades que aquele middleware não oferece: é pública quando `WIKI_PUBLIC_ENABLED=true`, e responde **404** em toda recusa (nunca 401/403), para não confirmar a existência do catálogo. A regra de escopo ficou idêntica; só a resposta de negação difere, de propósito. |
| 4 | Corrigido | O caminho já bloqueado passou a reinserir a entrada no `Map`, e a evicção sob pressão passou a ordenar por `resetAt` em vez de ordem de inserção. Limitação "N instâncias = N× cada limite" documentada no topo do arquivo. |
| 5 | Corrigido | `requireAllowedOrigin` passou a usar `isAllowedOrigin` do CORS (fonte de verdade única, cobrindo `CORS_ORIGIN`), e o bypass foi restringido a `NODE_ENV === "development"` — staging deixa de rodar sem verificação. Lógica extraída em `shouldBypassOriginCheck` e `isRequestOriginAllowed` para ficar testável. |
| 6 | Mitigado (refatoração completa não implementada) | Teto de 366 dias no período em `resolvePeriod`, o que fecha o vetor de exaustão de memória por construção. A paginação real em SQL e a migração de summary/sources para agregação (`COUNT`/`SUM`/`GROUP BY`) **não** foram feitas: é uma reescrita das quatro consultas que compartilham `fetchFinancePayments`, com risco de divergência em relatório financeiro desproporcional à severidade MÉDIA. Fica recomendado. |
| 7 | Corrigido parcialmente | Corte por inatividade implementado: `SESSION_IDLE_TIMEOUT_HOURS` (padrão 48) aplicado em `findActiveByTokenHash` e em `revokeExpired`. **Rotação** do token de sessão em eventos sensíveis não foi implementada: na troca de senha todas as sessões já são revogadas (item 1), o que torna a rotação redundante nesse caminho; para vínculo/desvínculo de Discord fica recomendado. |
| 8 | Corrigido parcialmente | Comparação trocada para `timingSafeEqual`. **Rotação** do token CSRF em eventos sensíveis não implementada — a revogação de sessão na troca de senha já invalida o hash CSRF junto com a sessão. |
| 9, 10 | Documentado (não é código) | Lembretes adicionados ao checklist de deploy do README: `RESEND_API_KEY` precisa ser a chave real da API, e `NODE_ENV`/`ALLOW_PAYMENT_SIMULATOR` do ambiente de produção. Nenhuma mudança de código, conforme instruído. |
| 11 | Corrigido | O fallback da chave HMAC deixou de derivar de `DATABASE_URL`; fora de produção passa a ser uma chave aleatória gerada a cada boot. |

## BAIXA

| # | Status | O que foi feito |
|---|---|---|
| 12 | Corrigido | `page` limitada a 1000 e lista de `itemType` limitada a 32 entradas. |
| 13 | Corrigido parcialmente | `receivedAt` (ISO, com fuso explícito) validado contra o relógio do servidor, janela `BATTLE_PASS_MISSION_MAX_SKEW_MINUTES` (padrão 10 min). `serverTimestamp` **não** é validado, de propósito: é horário local do jogo em `"YYYY/MM/DD HH:mm:ss"`, sem fuso — compará-lo ao relógio do backend rejeitaria tráfego legítimo sempre que os dois processos rodassem em fusos diferentes. Ele segue apenas como discriminador de dedup. Rate limit adicional por conta/missão não implementado: os limites diário e de temporada já existentes limitam o abuso. |
| 14 | Corrigido | A escrita final de `blocksGranted` passou a usar `updateMany` com concorrência otimista (`WHERE blocksGranted = <valor lido>`). Optou-se por isso em vez de lock: um `pg_advisory_xact_lock` só em volta do `upsert` não serializaria o read-modify-write, e segurá-lo durante as concessões conflitaria com as transações próprias de `grantBattlePassXp`. |
| 15 | **Não implementado — quebraria o cadastro** | `requireCsrf` exige o cookie de **sessão**; `/register/connect` e `/register/complete` rodam durante o cadastro, antes de existir sessão (usam o cookie de grant de registro). Adicionar o middleware faria as duas rotas responderem 401 sempre. A proteção efetiva delas continua sendo `requireAllowedOrigin` mais o cookie de grant de vida curta. Fechar de verdade exigiria um token CSRF ligado ao cookie de registro — recomendado, não trivial. |
| 16 | Corrigido | `GET /auth/me` passou a ter `requireAllowedOrigin`. Sem CSRF por ser leitura (não há mutação); o rate limit global de 100 req/min já cobre a rota. |
| 17 | Corrigido | Payload do desafio de reCAPTCHA cifrado em repouso com o mesmo envelope AES-256-GCM de `PendingGameAccount`, com leitura retrocompatível para desafios criados antes do deploy. O cron de retenção já removia os expirados, então essa metade do achado já estava satisfeita. Nota: a coluna `email` da mesma tabela continua em claro — ela é necessária para a consulta de rate limit por e-mail. |
| 18 | Já existia | A validação explícita `inviterUserId !== invitedUserId` já está em `createSynchronizedAccount`. Na prática ela nunca dispara: o id do convidado é gerado na mesma transação, então nunca coincide com o do convidador. O abuso real (criar uma segunda conta e usar o próprio código) não é detectável por comparação de id e continua limitado pelo custo de 5 dias de atividade real no jogo. |
| 19 | Corrigido | `encodeURIComponent` aplicado em `CodexItemIcon`. |
| 20 | Corrigido parcialmente | `getAdminSummary` passou a ter `take` (500) com aviso em log se o teto for atingido — o shape da resposta foi mantido de propósito, para não quebrar os consumidores. `arena-wins.service.ts:49` **não** recebeu `take`: é um cron que precisa iterar **todas** as contas vinculadas, e um limite silencioso deixaria usuários sem receber XP. Paginação por cursor fica recomendada. |
| 21 | Documentado como aceito | `style-src 'unsafe-inline'` é necessário para os estilos inline que o widget do reCAPTCHA injeta. Justificativa registrada em `public/_headers`. É o único afrouxamento da política: `script-src` não tem `unsafe-inline` nem `unsafe-eval`, e o novo teste garante isso. |
| 22 | Corrigido | O teste de headers passou a verificar o conteúdo das diretivas (`default-src 'self'`, `object-src 'none'`, `frame-ancestors 'none'`, ausência de curingas, ausência de `unsafe-inline`/`unsafe-eval` em `script-src`) e um piso de 1 ano para o `max-age` do HSTS, mais `includeSubDomains` e `preload`. |
| 23 | **Não implementado** | Subir `memoryCost` para 47104 exige medir a latência de login sob carga real, o que não é possível aqui. Os parâmetros atuais atendem o mínimo da OWASP. Recomendado, com teste de performance antes de aplicar. |
| 24 | Corrigido | `.gitignore` raiz reescrito em UTF-8/LF puro, sem os bytes NUL da cauda UTF-16LE e sem o bloco duplicado. Verificado que os três `.env` continuam ignorados. |
| 25 | Corrigido | Workflow `.github/workflows/secret-scan.yml` rodando gitleaks em push, PR e disparo manual, com `fetch-depth: 0` para varrer o histórico. |
| 26 | Já documentado | A premissa de API same-origin para `connect-src 'self'` já constava no checklist de deploy do README; um comentário explícito foi adicionado também em `public/_headers`. |

## Testes adicionados

- `backend/src/modules/security/audit-2026-09-08.test.ts` — itens 1, 4, 7, 8, 11, 13, 17.
- `backend/src/middlewares/origin-check.test.ts` — item 5.
- `backend/src/modules/dashboard/finance-period-limit.test.ts` — item 6.
- `backend/src/modules/codex/codex-pagination-limits.test.ts` — item 12.
- `backend/src/modules/battle-pass/mission-webhook.routes.test.ts` — item 13 (caso novo).
- `scripts/security-static-headers.test.mjs` — item 22 (três casos novos).

## Testes existentes atualizados

- `wiki-public-enabled.routes.test.ts` — codificava a própria falha do item 3 (afirmava que `battle_pass`, `reward_scale` e `daily_login` liam o catálogo). Agora afirma o contrário, e que só `*` e `wiki_read` passam.
- `arena-wins.service.test.ts` — stub de `updateMany` adicionado, replicando a guarda otimista do item 14.
- `mission-webhook.routes.test.ts` — fixtures de `receivedAt` passaram de data fixa no passado para valores relativos ao momento da execução, exigência do item 13.
