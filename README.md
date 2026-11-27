# Site Royal

Frontend e backend do módulo inicial de autenticação do Site Universe.

## Escopo atual

Este módulo cobre:

- Home
- Login
- Registro
- Verificação de e-mail
- Recuperação de senha
- Redefinição de senha
- Painel do usuário protegido por sessão real
- Atualização segura de contas antigas, com sessão temporária httpOnly

Não inclui Stripe, carrinho, OAuth ou 2FA/MFA.

## Ferramenta administrativa

A ferramenta administrativa oficial e a **Life Admin Tool Royal em Node/Electron**.
Ela consome as rotas HTTP administrativas do backend com `X-Admin-Api-Key` e os
escopos exigidos por cada operacao. Esses contratos nao dependem de runtime, bridge
desktop ou framework de interface: permanecem APIs HTTP genericas e podem ser usados
pelo cliente Node/Electron sem adaptacoes especificas no backend.

O codigo da ferramenta desktop vive fora deste repositorio. Este repositorio mantem
somente os endpoints, autenticacao, validacao e auditoria do lado servidor.

## Loja de AP e Escala

- A Loja usa `store_packages` como fonte da verdade de preco, moeda e quantidade de AP.
- O frontend envia somente o codigo do pacote ao criar pedido; preco e AP nao sao confiados ao frontend.
- A tela da loja carrega pacotes por `GET /api/store/packages`.
- `POST /orders` cria pedido `pending_payment` e pagamento `pending`; nao aprova pagamento.
- A criacao de pedido envia apenas `packageCode` e `Idempotency-Key`.
- `GET /orders` lista somente os últimos pedidos do usuário logado, sem aceitar `userId` do frontend.
- A tela de Histórico/Atividades mostra pedidos reais de AP e estado vazio quando não houver pedidos.
- O painel mostra saldo AP a partir de `/users/me/dashboard`.
- O Site Universe aceita **somente Pix**, via **Woovi/OpenPix**. Não há cartão, boleto, link com múltiplos métodos nem seletor de método.
- A cobrança Pix fica habilitada quando `WOOVI_APP_ID`, `WOOVI_BASE_URL` e `WOOVI_WEBHOOK_PUBLIC_KEY` estão configurados no backend; a configuração de produção é validada no boot.
- Quando a cobrança Pix é criada na Woovi, `POST /orders` retorna somente os dados públicos necessários para pagamento e acompanhamento; caso contrário, o pedido permanece pendente e a UI informa a indisponibilidade.
- O `correlationID` da cobrança Woovi deriva do pedido interno e é usado para reconciliar o webhook sem confiar no cliente.
- `GET /orders/:orderNumber/status` permite ao usuário atualizar o status do próprio pedido; a confirmação continua sendo server-to-server no backend.
- O webhook público `POST /webhooks/woovi` valida `x-webhook-signature` com RSA-SHA256 e a chave pública configurada, reconcilia a cobrança server-to-server e só então chama `approvePaymentFromVerifiedWebhook`.
- A aprovacao de pagamento fica somente na funcao interna `approvePaymentFromVerifiedWebhook`, após validação real do provider.
- Compras aprovadas no Site Universe somam AP ao ciclo ativo da escala por `user_reward_cycle_progress_events`.
- Compras aprovadas tambem criam `game_deliveries` do tipo `CREDIT_AP` para credito em `gf_ms.tb_user.pvalues`.
- O backend usa somente o pedido/pagamento aprovado para definir AP; o frontend nao envia AP, preco, `userId` ou conta GF.
- A tela da escala carrega progresso, status dos ranks e itens das caixas por `GET /api/rewards/scale`.
- Cada rank pode ser resgatado uma vez por ciclo em `user_reward_tier_claims`.
- O resgate de caixa usa `POST /api/rewards/tiers/:tierCode/claim` com `Idempotency-Key` e cria `game_deliveries` do tipo `REWARD_BOX`.
- Ranks liberados podem ser resgatados em qualquer ordem; cada rank depende apenas da propria meta de AP no ciclo.
- O ciclo fecha somente quando todos os ranks ativos do ciclo forem resgatados.
- Ao fechar o ciclo, o backend preserva excedente acima da meta do ultimo rank ativo (40.000 com os sete ranks ativos).
- `box_game_item_id` em `reward_tiers` guarda o item_id da caixa unica entregue no item mall do jogo.
- `game_item_id` em `reward_tier_items` continua interno para os itens visuais e nao aparece nas respostas publicas.
- Com `GAME_DELIVERY_ENABLED=false`, o backend registra `game_deliveries`, mas nao escreve no banco GF.
- Com `GAME_DELIVERY_ENABLED=true`, o backend processa `CREDIT_AP` em `gf_ms.tb_user` e `REWARD_BOX` em `gf_ls.item_receivable`.
- Os nomes internos `up_amount`, `required_up_total` e `accumulated_up` continuam por compatibilidade de schema, mas a exibicao publica usa AP.
- Nao ha gateway de pagamento alternativo nem integracao com FFAccount nesta etapa.

## Hardening transacional (pagamento, Unicoin, resgate, entrega)

A moeda publica e Unicoin; nomes internos como `up_amount`, `reward_amount`,
`pvalues` e `AP` permanecem por compatibilidade com o Grand Fantasia.

### Responsabilidades

- O **backend** valida a assinatura do webhook e confirma o status e o valor
  server-to-server na Woovi antes de chamar a transacao interna. As chamadas HTTP
  a Woovi acontecem fora da transacao.
- O **PostgreSQL** garante a consistencia final via transacoes Prisma com
  `SELECT ... FOR UPDATE` e indices unicos. Nao ha funcao PL/pgSQL: a atomicidade
  ja e garantida pelos locks de linha + constraints, sem fragmentar a logica de
  entrega GF entre SQL e TypeScript.

### Aprovacao de pagamento — `approvePaymentFromVerifiedWebhook`

Roda em uma unica `prisma.$transaction`:

1. `SELECT ... FOR UPDATE` na linha de `payments` e na de `orders` (serializa
   webhooks concorrentes/duplicados).
2. Se o pagamento ja esta `approved`, retorna idempotente sem reprocessar.
3. Rejeita status nao aprovavel e divergencia de valor/moeda/pacote. Se a Woovi
   confirmar o Pix apos o vencimento local, registra a confirmacao tardia e segue
   com a aprovacao. A entrega fica retida com `approved_held` quando a conta estiver
   suspensa/excluida ou o e-mail estiver sem a verificacao exigida.
4. Em caso de aprovacao: marca `order=paid` + `payment=approved`, cria
   `wallet_transactions` (credito Unicoin), `reward_deliveries` e `game_deliveries`
   do tipo `CREDIT_AP` — cada um protegido por `idempotency_key` unico.

Idempotencia garantida no banco por indices parciais:
`payments_one_approved_per_order_key` (um aprovado por pedido),
`wallet_transactions_credit_purchase_payment_key` (um credito por pagamento),
`payments_provider_provider_payment_id_key` (um `provider_payment_id` por
provedor; `NULL` permanece permitido), alem dos `idempotency_key` unicos.

### Resgate da Escala — `claimTier`

Roda em uma unica `prisma.$transaction`:

1. `userId` vem da **sessao** validada, nunca do frontend.
2. `SELECT ... FOR UPDATE` na linha de `user_reward_cycles` (serializa resgates
   concorrentes do mesmo ciclo e mantem a contagem de ranks consistente).
3. Re-checa usuario ativo + e-mail verificado dentro da transacao.
4. Valida meta de Unicoin do ciclo, rank liberado, e `box_game_item_id` presente.
5. Cria o claim e a `game_deliveries` `REWARD_BOX` uma unica vez. Duplo clique e
   requests paralelas sao barrados por `user_reward_tier_claims` unico
   (`user_reward_cycle_id, reward_tier_id`) + `idempotency_keys`.

Caixas definitivas por rank: rank_1=60117, rank_2=60118, rank_3=60119,
rank_4=60120, rank_5=60121, rank_6=60122, rank_7=62572.
Metas acumuladas no ciclo: 1.000, 3.000, 7.000, 12.000, 20.000, 30.000 e 40.000.
O resgate entrega somente uma caixa; `reward_option_contents` fornece os itens visuais.
Os nomes e icones da Escala sao lidos do catalogo `items`, importado dos INI em
`backend/game-data/ini`. A conversao de DDS usa `backend/game-data/icons` e grava
somente os PNG ausentes em `public/icons`.

### Como testar idempotencia/concorrencia (manual)

1. Crie um pedido Pix com usuario verificado e confirme o pagamento em ambiente
   de testes (`/webhooks/woovi` ou simulador dev). Confirme **um** credito e **uma**
   entrega do jogo.
2. Reenvie o mesmo webhook. Confirme que apenas o credito e a entrega originais
   existem.
3. Dispare dois webhooks em paralelo para o mesmo pagamento: apenas um credita;
   o outro retorna idempotente (garantido por `FOR UPDATE` +
   `payments_one_approved_per_order_key`).
4. Coloque o vencimento local de um pedido no passado e confirme o Pix pela
   Woovi. Verifique o evento `PAYMENT_APPROVE_LATE_CONFIRMED` e a entrega.
5. Suspenda o usuario depois de criar a cobranca e confirme o Pix. Verifique o
   status `approved_held` e a retencao da entrega.
6. Na Escala, clique "Resgatar" duas vezes rapidamente / em duas abas: apenas uma
   `game_deliveries` `REWARD_BOX` e criada.

### Rollback seguro

- Esta etapa nao alterou dados nem removeu colunas. A unica migration trazida e
  de reconciliacao (`admin_audit_logs`, default de role, IDs das caixas) ja
  aplicada no banco. Reverter o codigo (git) restaura o comportamento anterior; os
  indices de idempotencia ja existiam desde `20260603000000_payment_domain_modeling`.

## Sincronização de senha site ↔ jogo

- Toda conta Royal nasce simultaneamente no site, em `gf_ms.tb_user` e em `gf_ls.accounts`.
- `game_accounts.user_id`, `game_login` e `game_account_id` mantêm o vínculo explícito entre o usuário do site e o `mid` do jogo.
- O site usa Argon2id; o jogo usa MD5 hexadecimal de 32 caracteres apenas por compatibilidade.
- Registro, redefinição por e-mail e alteração autenticada passam por `PasswordSynchronizationService`.
- A alteração autenticada está em `/painel/seguranca` e exige senha atual, sessão, CSRF e rate limit.
- A atualização do jogo é feita primeiro. Se a transação do site falhar, os hashes anteriores do jogo são restaurados.
- Um advisory lock por `userId` serializa alterações concorrentes da mesma conta.
- Após troca ou redefinição, todas as sessões e tokens de redefinição anteriores são invalidados.
- Senha em texto puro e hashes nunca são registrados em logs, respostas ou auditoria.
- Alterações diretas no banco GF não podem ser propagadas ao site: MD5 não permite recuperar a senha original nem gerar Argon2id.
- O Royal não possui fluxo de migração, vinculação ou atualização de conta antiga.

## Stack

Frontend:

- React
- Vite
- TypeScript
- Tailwind CSS
- React Router
- React Hook Form
- Zod

Backend:

- Fastify
- TypeScript
- Prisma
- PostgreSQL
- Cookie httpOnly com sessão opaca
- CSRF no logout autenticado
- Argon2id para senha

## Como rodar localmente

### Checklist obrigatório de hardening

- Restrinja os arquivos `.env` ao usuário que executa o processo. No Linux/VPS use
  `chmod 600 .env backend/.env`. No Windows, remova herança e conceda acesso somente
  à conta do serviço, por exemplo: `icacls .env /inheritance:r /grant:r "%USERNAME%:F"`
  e repita para `backend/.env`. Confirme a ACL antes de iniciar o backend.
- `GF_DB_SSL=false` deve preferencialmente ficar restrito a rede privada e
  confiável (mesma VPC/VLAN ou túnel SSH). Em rede pública, use `GF_DB_SSL=true`
  e certificados válidos quando o PostgreSQL GF suportar SSL.
  **Exceção operacional temporária:** enquanto o suporte a SSL no banco do jogo
  é confirmado, SSL desativado em host não reconhecido como privado/loopback
  emite `AVISO DE SEGURANCA` em stderr a cada startup de produção, incluindo
  `GF_DB_HOST`, mas não impede o boot. O tráfego pode estar sem criptografia.
  Os demais bloqueios de configuração de produção continuam fatais. Confirme
  com o administrador: reative `GF_DB_SSL=true` assim que houver suporte real;
  se não houver, manter `false` exige registrar a limitação e a aceitação do risco.
  O backend não altera automaticamente essa decisão operacional.
- Em produção, `ADMIN_RESET_CONFIRMATION_CODE` e `ADMIN_HIGH_VALUE_CONFIRMATION_CODE`
  devem ter no mínimo 20 caracteres, incluindo número e caractere especial, e precisam
  ser diferentes. O segundo código protege recargas de AP acima de 1.000.000 e envios
  acima de 100 unidades; os limites absolutos são 10.000.000 AP e 1.000 itens.
- Novas API keys administrativas expiram por padrão em 90 dias e devem ser renovadas
  antes do vencimento. Keys legadas sem expiração continuam válidas para compatibilidade.

Banco:

- PostgreSQL precisa estar rodando.
- Configure `DATABASE_URL` em `backend/.env`.
- No `postgresql.conf`, restrinja `listen_addresses` a `localhost` (ou ao IP privado
  específico realmente necessário), nunca a `0.0.0.0` sem firewall e justificativa.
  Revise também o `pg_hba.conf`: permita somente bancos, usuários e redes necessários,
  use autenticação forte e reinicie/recarregue o serviço após validar a configuração.

Backend:

```bash
cd backend
npm ci
npm run dev
```

Frontend:

```bash
npm ci
npm run dev
```

Depois abra o endereço exibido pelo Vite, normalmente `http://localhost:5173`.

### Testes automatizados do backend

Use um PostgreSQL **local e exclusivo para testes**, com usuario e banco cujos
nomes terminem em `_test` (por exemplo `gfroyal_test`). Nunca use o banco ou as
credenciais de producao: os testes de integracao escrevem dados reais. Crie o
usuario com senha propria e o banco com esse usuario como proprietario; ele
precisa poder aplicar migrations e criar tabelas temporarias. O exemplo usa a
porta local `55432`; ajuste para a porta da sua instancia dedicada.

1. Copie `backend/.env.test.example` para `backend/.env.test` e preencha a senha,
   porta, usuario e banco de teste em `DATABASE_URL`. `.env.test` nao e versionado.
2. Em `backend`, execute `npm ci` e `npm run prisma:generate`.
3. Execute `npm run test:setup` para aplicar as migrations (incluindo os catalogos
   usados pelos testes) no banco dedicado. Nao ha reset automatico do banco.
4. Execute `npm test`. Todos os testes de integracao sao executados, sem skips.

O runner funciona em Windows e Linux, exige `.env.test` e nao usa `.env` como
fallback. Ele descarta as variaveis externas da aplicacao, carrega a configuracao
de teste e sempre define `NODE_ENV=development`, mesmo se o shell ou `.env.test`
disser `production`. A suite existente espera esse modo; testes especificos de
seguranca selecionam explicitamente os modos estritos. A verificacao de origem
e reCAPTCHA em producao nao foi alterada. `DOTENV_CONFIG_PATH` aponta para o
arquivo isolado ao carregar a configuracao do backend.

Para reproduzir o cenario adverso no PowerShell:

```powershell
$env:NODE_ENV = 'production'
npm test
```

Em Linux: `NODE_ENV=production npm test`. Execute tambem `npm test` na raiz e em
`discord-content-bot` para as suites de frontend e bot.

### Checklist obrigatório de deploy em produção

1. Instale exatamente o lockfile com `npm ci --omit=dev` em cada artefato de runtime
   (ou `npm ci` quando o build exigir dependências de desenvolvimento); não use `npm install`.
2. Faça e valide um backup restaurável do PostgreSQL do site.
3. No artefato exato que será publicado, rode `cd backend` e `npx prisma migrate deploy`.
4. Se a migration falhar, interrompa o deploy; não inicie o processo com schema antigo.
5. Só depois das migrations concluídas inicie/reinicie backend e frontend e faça o smoke test.
6. Confira o `.env` do ambiente de produção antes de subir (auditoria de 2026-09-08):
   - `NODE_ENV=production` e `ALLOW_PAYMENT_SIMULATOR=false`. O código já bloqueia o
     simulador fora de desenvolvimento (`env.ts`, `app.ts`), mas o valor não deve ser
     herdado do `.env` local mesmo assim.
   - `RESEND_API_KEY` precisa ser a **chave** real da API do Resend. O `.env` de
     desenvolvimento carrega o endereço `onboarding@resend.dev` nesse campo, que não é
     uma chave: com ele o envio de e-mail falha ou cai no provedor de console.
   - `SECURITY_EVENT_HMAC_KEY` é obrigatória em produção (a validação de env já
     interrompe o boot sem ela). Fora de produção passou a ser gerada aleatoriamente a
     cada boot, nunca mais derivada de `DATABASE_URL`.
   - `SESSION_IDLE_TIMEOUT_HOURS` (padrão 48) define o corte por inatividade das
     sessões, complementar ao TTL absoluto.

O arquivo `public/_headers` é copiado pelo Vite para o artefato estático e define CSP,
HSTS, proteção contra framing, `nosniff`, política de referenciador e permissões. O proxy
ou provedor estático precisa honrar esse arquivo; confirme os headers com `curl -I` após
cada deploy. O rate limit adicional em memória pressupõe uma única instância Node. Antes
de escalar horizontalmente ou executar qualquer segunda réplica, migre **todos** os
buckets para Redis ou outro armazenamento compartilhado; múltiplas instâncias com os
Maps atuais multiplicariam os limites e não coordenariam bloqueios.

O frontend chama a API pela mesma origem em produção (proxy reverso), permitindo que a
CSP mantenha `connect-src 'self'` mais somente os endpoints do Google reCAPTCHA. Se a API
for separada no futuro, inclua exclusivamente a origem exata em `public/_headers`.

### Retenção e decisões operacionais de segurança

- O cron diário `DATA_RETENTION_CRON_EXPRESSION` remove tokens expirados após 30 dias,
  sessões expiradas/revogadas após 90 dias, buckets após 2 dias e eventos operacionais
  de convite após 400 dias. Dados de IP/user-agent são anonimizados após 180 dias nos
  eventos de segurança, 1 ano na auditoria administrativa e 5 anos na auditoria financeira.
- Pedidos, pagamentos, entregas, resgates e vínculos de convite não são apagados pelo cron:
  podem sustentar saldo, reconciliação, antifraude, defesa de direitos e obrigações legais.
  Exclusões desses registros exigem procedimento revisado pelo responsável jurídico.
- O vínculo de convite permanece 1:1 e permanente por desenho do produto. Permitir troca
  afetaria atribuição histórica e recompensas; qualquer mudança futura exige regra de
  negócio, migração e trilha de auditoria próprias (SEC-32, sem alteração de schema agora).
- Falhas de login usam throttling progressivo e eventos de segurança. Não há e-mail
  automático a cada bloqueio para não criar um vetor de spam disparável por atacante.
- Pagamentos aprovados para conta bloqueada/excluída ou e-mail não verificado ficam em
  `approved_held`, sem entrega, e só são liberados pela rota administrativa auditada.
- Escritas administrativas no GF com resultado externo incerto ficam em
  `unknown_external_outcome`; o operador deve reconciliar como confirmado ou não aplicado
  antes que uma nova tentativa seja aceita.

## Variáveis de ambiente

Frontend (`.env`):

```env
VITE_API_URL=http://localhost:3333
```

Backend (`backend/.env`):

```env
DATABASE_URL=
NODE_ENV=development
HOST=127.0.0.1
PORT=3333
FRONTEND_URL=http://localhost:5173
APP_PUBLIC_URL=http://localhost:5173
TRUSTED_PROXY_CIDRS=103.21.244.0/22,103.22.200.0/22,103.31.4.0/22,104.16.0.0/13,104.24.0.0/14,108.162.192.0/18,131.0.72.0/22,141.101.64.0/18,162.158.0.0/15,172.64.0.0/13,173.245.48.0/20,188.114.96.0/20,190.93.240.0/20,197.234.240.0/22,198.41.128.0/17,2400:cb00::/32,2606:4700::/32,2803:f800::/32,2405:b500::/32,2405:8100::/32,2a06:98c0::/29,2c0f:f248::/32
SESSION_COOKIE_NAME=site_universe_session
SESSION_TTL_DAYS=7
SECURITY_EVENT_HMAC_KEY=gere-um-segredo-aleatorio-de-pelo-menos-32-caracteres
# OAuth2 oficial do Discord. O secret existe somente no backend.
DISCORD_CLIENT_ID=
DISCORD_CLIENT_SECRET=
DISCORD_REDIRECT_URI=http://localhost:3333/api/integrations/discord/callback
EMAIL_PROVIDER=resend
RESEND_API_KEY=
EMAIL_FROM="Site Universe <onboarding@resend.dev>"
EMAIL_VERIFICATION_TOKEN_TTL_HOURS=24
EMAIL_VERIFICATION_EXPIRES_MINUTES=30
EMAIL_VERIFICATION_CODE_LENGTH=6
EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS=60
EMAIL_VERIFICATION_MAX_PER_HOUR=5
EMAIL_REQUIRE_VERIFIED=true
PASSWORD_RESET_TOKEN_TTL_MINUTES=30
RATE_LIMIT_GLOBAL_MAX=100
RATE_LIMIT_GLOBAL_WINDOW=1 minute
LOGIN_RATE_LIMIT_MAX=5
LOGIN_RATE_LIMIT_WINDOW=1 minute
LOGIN_ACCOUNT_LOCK_MAX_FAILURES=5
LOGIN_ACCOUNT_LOCK_MINUTES=15
REGISTER_RATE_LIMIT_MAX=5
REGISTER_RATE_LIMIT_WINDOW=10 minutes
PASSWORD_RESET_RATE_LIMIT_MAX=5
PASSWORD_RESET_RATE_LIMIT_WINDOW=15 minutes
EMAIL_VERIFICATION_RATE_LIMIT_MAX=5
EMAIL_VERIFICATION_RATE_LIMIT_WINDOW=15 minutes
GF_DB_HOST=
GF_DB_PORT=5432
GF_DB_USER=
GF_DB_PASSWORD=
GF_DB_NAME=gf_ms
GF_ACCOUNT_DB_NAME=gf_ls
GF_DB_SSL=false
GAME_DELIVERY_ENABLED=false
GAME_DELIVERY_LEASE_MINUTES=10
PENDING_GAME_ACCOUNT_ENCRYPTION_KEY=
```

As variáveis da Woovi ficam documentadas em `backend/.env.example`, sem valores reais.
App ID e chave pública existem somente no backend. O sistema aceita **somente Pix via Woovi/OpenPix**.

#### Webhook e teste de Pix (Woovi/OpenPix)

- Configure `WOOVI_APP_ID`, `WOOVI_BASE_URL` e a chave pública PEM em
  `WOOVI_WEBHOOK_PUBLIC_KEY`; nunca exponha essas configurações ao frontend.
- O webhook ativo é `POST {APP_PUBLIC_API}/webhooks/woovi`; a assinatura
  `x-webhook-signature` é validada com RSA-SHA256 e a cobrança é reconciliada antes da aprovação.
- O simulador exige `NODE_ENV=development`, `ALLOW_PAYMENT_SIMULATOR=true`, bind local e origem de rede loopback. Um ambiente de desenvolvimento nunca deve ser publicado por proxy ou porta externa.
- Em desenvolvimento, `HOST` assume `127.0.0.1`. Em produção, `HOST` é obrigatório e o
  boot falha se estiver ausente; use `127.0.0.1` quando Nginx ou Cloudflare Tunnel estiver
  na mesma máquina. Só use outro endereço após revisar firewall e topologia.

### Produção atrás da Cloudflare

1. No DNS da Cloudflare, crie os registros A/AAAA do domínio apontando para o IP da VPS e deixe-os **Proxied** (nuvem laranja). Restrinja o firewall da VPS para aceitar HTTP/HTTPS de entrada somente das [faixas oficiais da Cloudflare](https://www.cloudflare.com/ips/), além do acesso administrativo necessário.
2. Em **SSL/TLS**, selecione **Full (strict)**. Esse modo cifra Cloudflare → VPS e valida o certificado de origem; use o certificado Let's Encrypt (ou outro certificado válido/Origin CA) já instalado na VPS. **Nunca use Flexible**: ele cifra apenas até a Cloudflare e deixa o trecho Cloudflare → VPS em HTTP, expondo cookies/sessões e permitindo ataques no caminho. `Full` sem strict cifra esse trecho, mas não valida o certificado de origem; use-o apenas como transição curta até corrigir o certificado.
3. Nesta arquitetura, o Nginx valida o IP do cliente vindo da Cloudflare e sobrescreve `X-Forwarded-For` com um único endereço validado em **todas** as rotas encaminhadas ao backend. Consulte [o procedimento de IP real](docs/real-client-ip.md) antes de ativar o backend.
4. Configure `TRUSTED_PROXY_CIDRS=127.0.0.1/32,::1/128` somente após preparar essa normalização no Nginx. O Fastify confia apenas no Nginx local; mantenha as faixas oficiais da Cloudflare atualizadas no Nginx. Nunca use `trustProxy: true`.

### Resend em desenvolvimento

Para testar envio real sem dominio verificado no Resend, use:

```env
EMAIL_PROVIDER=resend
EMAIL_FROM="Site Universe <onboarding@resend.dev>"
```

Com `onboarding@resend.dev`, o Resend permite envio apenas para o e-mail associado a propria conta Resend. Enviar para outro destinatario pode retornar `403 Testing domain restriction`.

Para producao, verifique um dominio proprio no Resend e troque `EMAIL_FROM` para um remetente desse dominio, por exemplo:

```env
EMAIL_FROM="Site Universe <noreply@seudominio.com>"
```

`RESEND_API_KEY` deve existir somente em `backend/.env`. Nao crie `VITE_RESEND_API_KEY`.

## Entregas ao Grand Fantasia

- `GF_DB_NAME=gf_ms` e usado para credito de AP em `tb_user.pvalues`, localizado por `tb_user.mid`.
- `GF_ACCOUNT_DB_NAME=gf_ls` e usado para inserir caixas em `item_receivable`.
- `GF_DB_SSL=false` e interpretado como boolean real; a string `"false"` nao ativa SSL.
- `GAME_DELIVERY_ENABLED=false` mantem entregas como `pending` em `game_deliveries` e nao escreve no GF.
- `GAME_DELIVERY_ENABLED=true` permite o processamento backend/worker das entregas no GF.
- O worker/processador interno nunca recebe `account_name`, AP ou `item_id` do frontend.
- AP vem do pedido aprovado no backend.
- A conta GF vem de `game_accounts.game_login` vinculada ao usuario.
- O item da caixa vem de `reward_tiers.box_game_item_id`.
- A migration `20260925000000_reward_scale_definitive_seven_ranks` atualiza os sete
  ranks por `code`, preservando IDs internos e claims historicos. Ela sucede a migration
  anterior que criou `rank_7` sem caixa. Antes do deploy, verificar o historico de
  migrations do banco; se `rank_7` foi criado manualmente antes da migration anterior,
  reconciliar esse historico antes de `prisma migrate deploy`.
- Na VPS, configurar `REWARD_SCALE_VISIBLE_TIERS_LIMIT=7` quando a Escala for ativada.
  Aplicar migrations e importar o catalogo atualizado em janela controlada antes da ativacao.
- Enquanto `box_game_item_id` estiver vazio, o resgate retorna erro seguro: `Recompensa indisponivel no momento.`

Para processar pendentes manualmente:

```bash
cd backend
npm run game-deliveries:process
```

## Teste local da sincronização GF

1. Configure `DATABASE_URL` para o banco do site Royal.
2. Configure `GF_DB_HOST`, `GF_DB_PORT`, `GF_DB_USER`, `GF_DB_PASSWORD`, `GF_DB_NAME=gf_ms`, `GF_ACCOUNT_DB_NAME=gf_ls` e `GF_DB_SSL`.
3. Rode as migrations e gere o Prisma Client no backend.
4. Inicie backend e frontend.
5. Registre uma conta nova e confirme que site, `gf_ms.tb_user`, `gf_ls.accounts` e `game_accounts` foram criados.
6. Acesse `/painel/seguranca`, informe a senha atual e altere a senha.
7. Confirme que o site aceita o novo Argon2id e rejeita a senha antiga.
8. Confirme que `gf_ms.tb_user.password`, `gf_ms.tb_user.pwd` e `gf_ls.accounts.password` contêm o mesmo MD5 novo.
9. Redefina por e-mail e repita as verificações nos dois lados.
10. Confirme que sessões antigas e tokens de redefinição anteriores foram revogados.

## Fluxo de autenticação

- O frontend usa `VITE_API_URL` para chamar o backend.
- Todas as chamadas ao backend usam `credentials: "include"`.
- O frontend não salva token, não usa JWT e não lê cookie httpOnly.
- A sessão real é validada com `GET /auth/me`.
- Logout chama `GET /auth/csrf` e depois `POST /auth/logout` com `X-CSRF-Token`.
- A verificação de e-mail é por **código manual** enviado via Resend; o e-mail não contém link clicável (evita link quebrado por porta/domínio errado em local/staging). O usuário digita o código na tela `/verify-email`.
- O código é salvo apenas como hash, expira em `EMAIL_VERIFICATION_EXPIRES_MINUTES`, é de uso único, limita tentativas (incremento atômico) e o reenvio tem cooldown + rate limit.
- O reset de senha continua por link (token salvo como hash).
- Em desenvolvimento (`EMAIL_PROVIDER=console`), o backend imprime o código no console; em produção use `EMAIL_PROVIDER=resend` com `RESEND_API_KEY`.
- O endpoint `GET /auth/verify-email?token=` ainda existe por compatibilidade, mas não é necessário: a verificação funciona somente com o código.

### Fallback por e-mail do reCAPTCHA (login e registro)

- O reCAPTCHA v3 devolve um score. Faixas: `score < RECAPTCHA_HARD_BLOCK_SCORE` (0.1) → bloqueio direto; `RECAPTCHA_HARD_BLOCK_SCORE ≤ score < RECAPTCHA_MIN_SCORE` (0.1–0.3) → **verificação adicional por e-mail**; `score ≥ RECAPTCHA_MIN_SCORE` → passa direto. Token inválido/expirado ou serviço indisponível continuam bloqueio imediato (sem fallback).
- A decisão só acontece **depois** de validar as credenciais (login) / os dados (registro), para nunca enviar código nem revelar existência de conta em uma tentativa inválida.
- Quando cai na faixa intermediária, o backend responde **HTTP 200** com `{ challenge: { challengeToken, purpose, expiresAt, maskedEmail } }` (sem cookie de sessão, sem criar o usuário ainda) e envia um código de 6 dígitos por e-mail (Resend). `challengeToken` é um token opaco; o banco guarda só o hash (`recaptcha_fallback_challenges`).
  - `POST /auth/login` e `POST /auth/register` podem retornar `{ user }` (fluxo normal) **ou** `{ challenge }` (fallback). O frontend precisa distinguir os dois formatos.
- O cliente conclui a ação em `POST /auth/recaptcha-fallback`. No registro, reenvia a senha junto com `{ challengeToken, code, purpose }`; ela não é armazenada e existe apenas durante a requisição. Em sucesso: login retorna `{ user }` + cookie de sessão; registro retorna **201** `{ user }`.
- Limites: no máximo `RECAPTCHA_FALLBACK_MAX_PER_HOUR` (3) códigos por e-mail/hora (contado no banco); código expira em `RECAPTCHA_FALLBACK_TTL_MINUTES` (10 min); no máximo `RECAPTCHA_FALLBACK_MAX_ATTEMPTS` (5) tentativas erradas antes de invalidar o challenge. Comparação do código é timing-safe; o código é salvo apenas como hash.

### Conta nova cria conta no jogo (GF)

- No registro (`POST /auth/register`), o nome de usuário informado é o login do jogo (`mid`).
- O backend cria primeiro a conta GF (`gf_ms.tb_user` + `gf_ls.accounts`), obtém o `idnum` e então cria usuário + vínculo `game_accounts` (status `linked`). Se a etapa local falhar, remove exatamente a conta GF recém-criada.
- A senha do site é salva com Argon2id; a senha do jogo é salva como MD5 apenas nos bancos GF (compatibilidade de login no jogo). O site nunca guarda MD5.
- `pvalues` inicial = 0. `idnum` é auto-gerado por `nextval('tb_user_idnum_seq')` no GF.
- Login/`mid` duplicado no GF é bloqueado (sem sobrescrever). E-mail duplicado no site é bloqueado.
- Se a criação GF falhar (banco GF indisponível), o registro falha com erro amigável e o usuário do site não é criado — sem estado inconsistente.
- Controle por `GAME_ACCOUNT_CREATION_ENABLED` (padrão `true`). `false` bloqueia novos registros; nunca cria usuário apenas no site.
- Login no site continua por e-mail; login no jogo continua pelo `mid`/senha do jogo.
- A compra de Unicoin continua bloqueada enquanto `emailVerifiedAt` estiver vazio (`403 EMAIL_NOT_VERIFIED`).

## Rotas principais

Frontend:

- `/`
- `/download`
- `/login`
- `/register`
- `/verify-email`
- `/verify-email?token=...`
- `/verificar-email?token=...`
- `/forgot-password`
- `/reset-password?token=...`
- `/painel`
- `/painel/seguranca`
- `/painel/loja`
- `/painel/recompensas`
- `/dashboard`
- `/dashboard/store`
- `/dashboard/rewards`
- `/terms`
- `/privacy`

Backend Auth:

- `POST /auth/register`
- `POST /auth/login`
- `POST /auth/recaptcha-fallback`
- `POST /auth/logout`
- `GET /auth/me`
- `GET /auth/csrf`
- `POST /auth/resend-verification-email`
- `GET /auth/verify-email?token=...`
- `POST /auth/verify-email-code`
- `POST /auth/forgot-password`
- `POST /auth/reset-password`
- `POST /auth/change-password`

Backend Loja e Recompensas:

- `GET /api/store/packages`
- `GET /api/rewards/scale`
- `POST /api/rewards/tiers/:tierCode/claim`
- `GET /orders`
- `GET /orders/:orderNumber/status`
- `POST /orders`
- `POST /webhooks/asaas`

## Validação antes de avançar

Frontend:

```bash
npm run build
```

Backend:

```bash
cd backend
npm run build
npx prisma validate
npx prisma migrate status
npm run prisma:generate
npm run game-deliveries:process
```
