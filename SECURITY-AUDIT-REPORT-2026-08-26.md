# Relatório de auditoria de segurança

**Projeto:** Grand Fantasia Royal  
**Data:** 26 de agosto de 2026  
**Método:** revisão estática somente leitura, testes locais e consolidação de 10 agentes especializados  
**Escopo:** frontend React/Vite, API Fastify/Prisma, integrações e pagamentos, bot Discord, ferramenta administrativa Python/WebView, configurações, dados, dependências e operação

## Resumo executivo

A auditoria confirmou **1 vulnerabilidade crítica**, **6 riscos altos** e diversos pontos médios de endurecimento, integridade e disponibilidade. O risco mais imediato é uma **DOM XSS na ferramenta administrativa**, pois dados de erro vindos do backend são inseridos em `innerHTML` e o JavaScript da página tem acesso direto à ponte Python privilegiada. Uma resposta maliciosa ou adulterada pode, portanto, virar operação administrativa.

Também merecem correção prioritária:

- possibilidade de duplicar AP/itens quando a gravação no banco do jogo tem resultado de rede ambíguo;
- senha web sincronizada para o banco legado usando MD5 sem sal;
- publicação de conteúdo do Discord sem autorização explícita de guild/autor/role, inclusive com um bypass no backfill;
- ausência de tratamento de refund/chargeback no webhook financeiro;
- transmissão condicional de chaves administrativas por HTTP;
- segredos operacionais do bot armazenados localmente em texto claro com permissões amplas.

Não foi encontrado IDOR confirmado nos resgates, Login Diário ou Passe de Batalha. Também não foram encontrados `eval`, `dangerouslySetInnerHTML` no React, token de sessão em `localStorage`, upload inseguro ou SQL injection em handlers HTTP. Os cookies do backend são `HttpOnly`, a API usa Helmet, CORS por allowlist, assinatura RSA no webhook Woovi e queries online parametrizadas.

### Classificação consolidada

| Severidade | Quantidade | Prazo sugerido |
|---|---:|---|
| Crítica | 1 | bloquear distribuição/uso até corrigir |
| Alta | 6 | 24–72 horas ou próximo hotfix |
| Média | 16 | 1–3 sprints |
| Baixa | 9 | backlog de hardening |

As quantidades representam achados consolidados e sem duplicatas. Riscos dependentes da topologia ou configuração estão marcados como **condicionais**.

## Achados críticos e altos

### SEC-01 — Crítica — DOM XSS alcança a ponte administrativa Python

**Evidência:** `life-admin-tool-python/web/renderer.js:190-198` interpola `error` em `innerHTML` sem escape; `life-admin-tool-python/life_admin/api_client.py:34-47` propaga mensagens de erro do backend; `life-admin-tool-python/main.py:20-30` expõe `js_api=bridge` à WebView. Outros sinks não escapados aparecem em `renderer.js:3387,3392`.

**Cenário:** backend comprometido, resposta refletida ou MITM devolve HTML com handler de evento. O payload executa na WebView e chama `window.adminTool`, contornando confirmações apenas visuais e acionando operações permitidas pela bridge.

**Impacto:** alteração de recompensas, resets/desvínculos, leitura/adulteração de dados e possível exfiltração da chave administrativa.

**Correção:**

1. substituir todos os sinks de dados externos por `textContent` e construção segura de DOM;
2. validar esquemas de cada resposta e escapar por contexto onde HTML for inevitável;
3. aplicar CSP local estrita (`default-src 'self'; script-src 'self'; connect-src 'none'; object-src 'none'; frame-src 'none'; base-uri 'none'`);
4. reduzir a bridge a métodos tipados, com confirmação/autorização também no backend;
5. adicionar testes com payloads HTML em erro, status, source e demais campos.

### SEC-02 — Alta — Entrega pode duplicar moeda ou item após resultado externo ambíguo

**Evidência:** `backend/src/modules/game-delivery/game-delivery.service.ts:398-405` só marca `externalWriteConfirmed` depois que a chamada ao banco GF retorna; em erro, `:458-490` marca a entrega como `failed`. O cron volta a selecionar entregas falhas em `:538-576`.

**Cenário:** o PostgreSQL GF executa/commita a mutação, mas a conexão cai antes do ACK. O site considera a tentativa falha e a repete.

**Impacto:** inflação de AP, itens duplicados e fraude ou perda de integridade econômica.

**Correção:** criar ledger/idempotency key no banco GF usando `gameDelivery.id` na mesma transação da mutação. Até isso existir, classificar qualquer erro pós-dispatch como `unknown_external_outcome`, bloquear retry automático e reconciliar com o banco GF.

### SEC-03 — Alta — A senha web é copiada para o legado usando MD5 sem sal

**Evidência:** `backend/src/modules/game-account/game-account.service.ts:58-60`; sincronização em `backend/src/modules/security/password-synchronization.service.ts:72-74,228,301`.

**Cenário:** vazamento de leitura do banco GF permite cracking offline barato. Como a mesma senha atende jogo e site, recuperar o MD5 neutraliza o Argon2 do banco principal.

**Impacto:** tomada de contas em massa e credential stuffing.

**Correção:** migrar o protocolo legado para Argon2id/scrypt/bcrypt com sal e, preferencialmente, separar as credenciais do jogo e do portal. Até a migração, usar senha aleatória distinta por sistema, segmentar o banco GF, reduzir privilégios e monitorar acessos.

### SEC-04 — Alta — Conteúdo Discord não valida guild, autor, role ou webhook

**Evidência:** `discord-content-bot/src/index.js:49-67`, `discord-content-bot/src/sync.js:36-53` e `discord-content-bot/src/parser.js:12-39` confiam basicamente no channel ID e no formato.

**Cenário:** qualquer membro/webhook que consiga enviar mensagem no canal configurado publica ou remove conteúdo exibido no site.

**Impacto:** defacement, phishing, rastreamento de visitantes e perda de conteúdo.

**Correção:** validar `guildId` e allowlist explícita de autores, webhook IDs e/ou roles; manter as ACLs do Discord staff-only; aplicar a mesma policy em create, update, delete e histórico.

### SEC-05 — Alta — Backfill do bot ignora o filtro anti-bot

**Evidência:** eventos em tempo real filtram `message.author?.bot` em `discord-content-bot/src/index.js:49-61`, mas `syncChannel` entrega todo o histórico para `processMessage` em `discord-content-bot/src/sync.js:47-53`.

**Cenário:** um bot/webhook malicioso publica enquanto o serviço está offline e o conteúdo é importado no reinício.

**Impacto:** bypass da única checagem de autor automatizado e persistência de conteúdo malicioso.

**Correção:** centralizar a policy dentro de `processMessage` ou em uma função única chamada por todos os fluxos; testar explicitamente o backfill.

### SEC-06 — Alta — Refund e chargeback não são processados

**Evidência:** `backend/src/modules/payments/woovi-webhook.service.ts:89-96` só processa evento terminado em `:CHARGE_COMPLETED`. O modelo já prevê refund/chargeback e reversão em `backend/prisma/migrations/20260603000000_payment_domain_modeling/migration.sql:22,48,72` e `backend/src/modules/dashboard/finance.service.ts:70-80`.

**Cenário:** um estorno autêntico é ignorado; pagamento e pedido permanecem aprovados e o benefício entregue não é bloqueado/revertido.

**Impacto:** perda financeira, saldo/itens indevidos e relatórios incorretos.

**Correção:** implementar máquina de estados para refund/chargeback/cancel, consumo idempotente dos eventos exatos da Woovi, ledger de reversão e fila de reconciliação manual quando a reversão automática não for segura.

### SEC-07 — Alta condicional — Chave administrativa pode trafegar por HTTP

**Evidência:** `life-admin-tool-python/life_admin/config.py:48-55` aceita HTTP para qualquer host; `life-admin-tool-python/life_admin/api_client.py:25-32` envia `X-Admin-Api-Key` em todas as chamadas.

**Cenário:** URL remota em HTTP, DNS adulterado ou rede hostil expõe a chave por MITM.

**Impacto:** tomada dos escopos administrativos associados à chave.

**Correção:** exigir HTTPS; permitir HTTP somente para loopback exato (`localhost`, `127.0.0.1`, `::1`); rejeitar userinfo/query/fragment/path inesperados; usar allowlist/pinning de host e confirmação forte ao mudar a origem.

## Achados médios

### SEC-08 — WebView privilegiada sem confinamento de navegação

`life-admin-tool-python/main.py:20-30` não bloqueia navegação, nova janela ou download fora do arquivo local. Uma XSS pode navegar para uma origem remota que, dependendo do backend pywebview, recebe novamente a bridge. Cancelar qualquer navegação/request/new-window fora da origem local exata e não expor o objeto Python inteiro.

### SEC-09 — Segredos do bot em texto claro e permissões locais amplas

O token Discord e o Bearer do webhook estão em `discord-content-bot/.env` e não aparecem no histórico Git, mas são legíveis por grupos locais amplos. Não reproduzir os valores; rotacionar ambos, migrar para secret manager/credenciais do systemd e aplicar ACL exclusiva/`0600` e `UMask=0077`.

### SEC-10 — reCAPTCHA não valida action, hostname e idade

`backend/src/modules/security/recaptcha.service.ts:83-125` registra, mas não compara `action`, `hostname` ou `challenge_ts`; tokens sem score passam em `:112-115`. Passar `expectedAction` para a verificação, exigir igualdade, hostname do frontend, TTL curto e comportamento coerente para v2/v3.

### SEC-11 — Rate limiter cresce sem expurgo e não é distribuído

`backend/src/modules/security/rate-limit.ts:22,50-68` guarda buckets em `Map` sem sweep. Chaves incluem e-mail controlado pelo atacante; entradas únicas ficam até reinício. Usar Redis/Valkey com TTL e operação atômica ou, no mínimo, LRU, teto e limpeza periódica. Um store compartilhado também impede bypass em múltiplas réplicas.

### SEC-12 — Lockout de conta permite negação de login

Após cinco erros, qualquer atacante que conheça o e-mail mantém a conta bloqueada por ciclos de 15 minutos (`backend/src/modules/auth/auth.service.ts:682-729`; `backend/src/modules/users/users.repository.ts:43-60`). Preferir backoff/soft throttling e desafio adicional; notificar o titular. Verificar o lock antes do Argon2 caro, mantendo hash dummy só para usuário inexistente.

### SEC-13 — Webhook confirmado pode entrar em retry permanente

Usuário suspenso/deletado ou e-mail não verificado faz a aprovação retornar 409 (`backend/src/modules/orders/orders.service.ts:845-885`); o catch redefine a idempotency key como `failed` (`woovi-webhook.service.ts:150-154`) e o evento volta a ser adquirido. Persistir estado `approved_held`, responder 2xx ao provedor, bloquear entrega e criar workflow de revisão/refund.

### SEC-14 — Dual-write de ações administrativas tem resultado desconhecido

Crédito de AP/envio de item grava no GF antes de concluir auditoria/idempotência (`backend/src/modules/game-delivery/admin-game-actions.controller.ts:71-94,151-177`). Crash entre as etapas pode induzir nova tentativa e duplicação. Aplicar idempotência no GF ou outbox/estado `unknown_external_outcome` com reconciliação.

### SEC-15 — Alteração pontual de reward não usa o segundo código de confirmação

O schema de edição pontual não exige `confirmationCode` (`backend/src/modules/battle-pass/battle-pass.schemas.ts:43-48`) e o controller muta diretamente (`battle-pass.controller.ts:188-200`), enquanto rotas vizinhas exigem o código. Alinhar a proteção ou documentar formalmente que a API key é o único fator.

### SEC-16 — URLs do feed permitem phishing e pixels de rastreamento

`backend/src/modules/discord-content/discord-content.schemas.ts:15,24` aceita imagem arbitrária e valida YouTube por substring; valores como `https://youtube.com.evil.test/` passam. O frontend carrega/navega para esses valores (`src/features/discord-content/HomeDiscordContent.tsx:10-18,74,99`). Parsear URL, exigir HTTPS e hostname exato, validar ID de vídeo e usar proxy/allowlist para imagens.

### SEC-17 — Frontend sem proteção anti-clickjacking/CSP versionada

`public/_redirects:1` só contém fallback e não há `_headers`/config equivalente; Helmet protege apenas a API (`backend/src/app.ts:53-69`). Confirmar headers reais do CDN e versionar CSP com `frame-ancestors`, `X-Frame-Options`, HSTS, `nosniff`, `Referrer-Policy` e `Permissions-Policy`. O achado é condicional caso o provedor já injete tudo externamente.

### SEC-18 — Processo de deploy não aplica migrations de produção

`backend/package.json:15` oferece `prisma migrate dev`; o checklist em `README.md:426-434` só executa status. Adicionar `prisma migrate deploy` como etapa bloqueante antes do start, com backup, readiness e rollback. Sem isso, migrations de hardening podem não chegar à produção.

### SEC-19 — TLS de aplicações e bancos não é fail-closed em produção

`backend/src/config/env.ts:33-50,92-101,226-298` permite URLs HTTP e `GF_DB_SSL=false`; pools GF usam TLS apenas quando a flag está ativa. Exigir HTTPS para URLs públicas/CORS/OAuth em produção e `sslmode=verify-full`/CA válida para bancos remotos. Exceções sem TLS devem ser explícitas e limitadas a loopback/VPC comprovada.

### SEC-20 — Reset do ranking usa timestamps incompatíveis e tem corrida

`backend/src/modules/ranking/ranking-season.service.ts:57-64,73-82,96-127` retorna o `now` da aplicação, mas compara com `savedAt` gerado pelo banco; a igualdade pode falhar. Cooldown, snapshot e baseline também não compartilham lock/transação. Retornar o registro criado e usar seu ID/`savedAt`; adicionar advisory lock/singleton job, unicidade por período e transação/estado explícito.

### SEC-21 — GET público de ranking escreve baseline e consulta sem limite

Rotas públicas em `backend/src/modules/ranking/ranking.routes.ts:16-33` podem provocar upsert de baseline em `ranking-season.service.ts:28-49`. O GF retorna todos os ativos sem `LIMIT` (`gf-database.service.ts:132-149`) e o slice ocorre depois. Remover escrita de GET, mover reancoragem para job confiável, aplicar `ORDER BY/LIMIT` no SQL, cache e limites/escape para busca.

### SEC-22 — Retenção indefinida de PII e canal LGPD inválido

Tokens, convites, claims, IP/user-agent e históricos não têm expurgo geral (`backend/prisma/schema.prisma:132-160,206-240,615-648`). A política reconhece a lacuna e ainda usa `contato@[dominio].com` (`docs/legal/POLITICA-DE-PRIVACIDADE.md:232-239`). Definir TTL, anonimização, DSAR, RPO/RTO e canal válido antes da publicação.

### SEC-23 — CSV exportado pela ferramenta admin permite formula injection

Exports em `life-admin-tool-python/web/renderer.js:3554-3581,3776-3784` não neutralizam células iniciadas em `=`, `+`, `-`, `@`, tab ou CR. Prefixar apóstrofo em campos perigosos, normalizar controles ou gerar XLSX com tipo string explícito.

## Achados baixos e hardening

| ID | Achado | Evidência/resolução resumida |
|---|---|---|
| SEC-24 | “Manter conectado” é apenas visual | `src/pages/Login.tsx:45,95,249-254` e `backend/src/config/cookies.ts:21-27`; implementar cookie de sessão quando falso ou remover a opção. |
| SEC-25 | CSS remoto sem SRI | `index.html:6-12`; self-host do Boxicons ou SRI+CSP. |
| SEC-26 | Evento financeiro aceito por sufixo | `woovi-webhook.service.ts:89`; comparar uma allowlist exata/versionada. |
| SEC-27 | Quantidades admin sem teto de negócio | `backend/src/modules/admin/admin.schemas.ts:366-383`; limites e aprovação reforçada para valores altos. |
| SEC-28 | Checkpoint do bot tem corrida entre canais | `discord-content-bot/src/checkpoint.js:21-26`; mutex global ou store transacional e temp file exclusivo. |
| SEC-29 | Backfill/log do bot permite DoS operacional | `sync.js:8-33,53` e `logger.js:4-10`; paginação streaming, backpressure, Retry-After, rotação e quotas. |
| SEC-30 | `.gitignore` não cobre variantes comuns | `.gitignore:5-14`; adicionar `.env*` com exceção, keystores, dumps/backups, `.npmrc`/`.pypirc` e scanner de segredo. Normalizar o fragmento UTF-16/NUL no final. |
| SEC-31 | Dependências Python não são reproduzíveis | `life-admin-tool-python/requirements.txt:1-3`; lock completo com hashes e `--require-hashes`. |
| SEC-32 | Convites são permanentes e ilimitados | `backend/prisma/schema.prisma:97-107`; expiração, revogação, `maxUses` e sinais anti-Sybil se houver vantagem. |

## Plano de correção recomendado

### Fase 0 — contenção imediata

1. suspender distribuição/uso da ferramenta administrativa até corrigir SEC-01;
2. rotacionar token e Bearer do bot, limitar ACL do arquivo e revisar conteúdo publicado recentemente;
3. desabilitar retry automático de entregas com resultado externo ambíguo;
4. garantir que canais Discord configurados são staff-only enquanto a allowlist não existe;
5. confirmar que URLs de backend/bot e bancos remotos usam TLS.

### Fase 1 — hotfix

1. eliminar sinks XSS, confinar WebView e reduzir a bridge;
2. centralizar autorização do bot e corrigir o backfill;
3. adicionar estado `unknown_external_outcome` e reconciliação para todas as dual-writes;
4. tratar refund/chargeback e pagamentos aprovados em hold;
5. validar `action`/hostname/idade do reCAPTCHA e corrigir o Map do rate limiter;
6. bloquear URLs HTTP remotas e validar hostnames do feed.

### Fase 2 — arquitetura e operação

1. migrar MD5/separar credenciais;
2. implementar idempotência/ledger transacional no GF;
3. corrigir ranking com lock, transação e queries limitadas;
4. automatizar `prisma migrate deploy`, backup, restore testado e observabilidade;
5. versionar headers do frontend e política TLS fail-closed;
6. implementar política de retenção/DSAR e atualizar documentos legais.

## Testes recomendados para impedir regressão

- payloads HTML em todos os campos e erros consumidos pela ferramenta admin;
- navegação externa, popup, download e acesso à bridge na WebView;
- falha de conexão exatamente depois do commit no GF;
- refund, chargeback, replay e pagamento aprovado para conta suspensa;
- mensagem de bot/webhook no tempo real e durante backfill;
- URL `youtube.com.evil.test`, esquemas não HTTPS e imagens externas;
- cardinalidade e expurgo do rate limiter em execução prolongada;
- duas instâncias executando reset de ranking simultaneamente;
- aplicação de migrations em ambiente limpo de staging;
- CSV com `=HYPERLINK(...)`, `+`, `-`, `@`, tab e CR.

## Validação executada

| Verificação | Resultado |
|---|---|
| Testes frontend | 28/28 passaram |
| Typecheck frontend | passou |
| Typecheck backend | passou |
| Testes bot Discord | 6/6 passaram |
| Testes ferramenta Python | 8/8 passaram |
| Locks npm | coerentes; dependências resolvidas do registry com integridade |
| `npm audit --offline` | nenhum advisory no cache local; não prova ausência de CVEs atuais |
| Suíte backend | não iniciou neste host por erro ambiental `tsx/libuv ENOMEM`; requer repetição em CI/host limpo |

Não foi feita exploração contra produção nem consulta online a bases atuais de CVE. Dependências devem ser reavaliadas em CI com rede e advisory database atualizada (`npm audit`, OSV/Dependabot e `pip-audit`).

## Cobertura dos 10 agentes

1. segredos e configuração;
2. autenticação/autorização e API backend;
3. dependências e supply chain;
4. frontend e segurança do cliente;
5. pagamentos, webhooks e entregas;
6. bot Discord;
7. ferramenta administrativa Python/WebView;
8. infraestrutura e deploy;
9. privacidade, ranking e lógica de negócio;
10. revisão adversarial e execução de testes.

## Observação final

O relatório separa vulnerabilidades confirmadas de riscos condicionais. Antes de fechar cada item condicional, valide a configuração real do CDN/Cloudflare, topologia dos bancos, armazenamento de segredos e política de backup da produção, pois esses controles podem existir fora do repositório.
