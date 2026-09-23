# Auditoria de segurança — 23/09/2026

Projeto: `C:\grand-fantasia-royal-site` · Commit observado: `54c48b79`.

**Resultado: 13 achados — 5 baixos, 5 médios e 3 altos. Nenhuma falha crítica confirmada. Nenhuma correção aplicada.** As gravidades consideram impacto e pré-condições; uma falha alta que exige acesso local não equivale a uma invasão remota sem autenticação.

## Escopo e método

- Revisão do frontend React/Vite, backend Fastify/Prisma, bot Discord, configurações, esquema/migrations e fluxos de autenticação, administração, pagamentos e recompensas. Inventário: 21 arquivos de rotas e 110 declarações de endpoints, incluindo aliases e desenvolvimento.
- Busca de operações perigosas, SQL dinâmico, renderização HTML, armazenamento de tokens, controles de acesso e segredos. Varredura por padrões de credenciais em 547 arquivos de texto versionados e consulta do histórico para arquivos `.env` e chaves privadas. Isso não substitui uma ferramenta completa de detecção de segredos em todos os objetos do histórico.
- `npm audit --json --ignore-scripts` nos três projetos: **zero vulnerabilidades conhecidas reportadas**, incluindo dependências de desenvolvimento. Nenhum pacote instalado ou atualizado nesta auditoria.
- Reproduções em memória com dependências simuladas e requisições `app.inject`. Não foram usados pagamentos, usuários ou bancos reais. A conexão de teste apontava para `127.0.0.1:1`; uma primeira reprodução encontrou um mock ausente e falhou nessa conexão fictícia, sendo repetida com o mock completo.
- Verificação das ACLs locais dos arquivos de segredos, sem imprimir seus valores.
- Os achados de auditorias antigas foram conferidos no código atual; itens já corrigidos não foram repetidos como vulnerabilidades atuais.

Esta é uma auditoria local de código e configuração. Não foram avaliados a infraestrutura implantada, firewall, permissões efetivas do PostgreSQL, configuração real do proxy/CDN, contas do Discord ou o cliente administrativo externo. Não foi realizado teste de carga nem ataque ao ambiente publicado. Ausência de um achado não comprova ausência de vulnerabilidades.

## Lista por gravidade, da menor para a maior

| ID | Gravidade | Achado | Evidência principal |
| --- | --- | --- | --- |
| SEC-01 | Baixa | Respostas privadas sem proibição explícita de cache | `backend/src/modules/auth/auth.controller.ts:160` |
| SEC-02 | Baixa | Código e estado OAuth registrados na URL dos logs | `backend/src/app.ts:45` |
| SEC-03 | Baixa | Hash de IP sem chave permite reidentificação por enumeração | `backend/src/modules/security/security-events.service.ts:45` |
| SEC-04 | Baixa | Cadastro não verificado reserva nome de jogo indefinidamente | `backend/prisma/schema.prisma:1083` |
| SEC-05 | Baixa | Consultas com custo crescente sem limites suficientes | `backend/src/modules/dashboard/finance.service.ts:383` |
| SEC-06 | Média | Cadastro revela a existência de um e-mail | `backend/src/modules/auth/auth.controller.ts:39` |
| SEC-07 | Média | Saturação do controle de rate limit devolve tentativas bloqueadas | `backend/src/modules/security/rate-limit.ts:48` |
| SEC-08 | Média | Limite horário de reenvio de verificação não contabiliza envios anteriores | `backend/src/modules/auth/auth.service.ts:1038` |
| SEC-09 | Média | Falha no COMMIT pode deixar senhas do site e jogo divergentes | `backend/src/modules/security/password-synchronization.service.ts:300` |
| SEC-10 | Média | Login concorrente pode criar sessão com senha antiga após redefinição | `backend/src/modules/auth/auth.service.ts:845` |
| SEC-11 | Alta | Senha do site também armazenada no jogo como MD5 sem salt | `backend/src/modules/game-account/game-account.service.ts:58` |
| SEC-12 | Alta | Estorno não revoga o Premium nem impede novos resgates correspondentes | `backend/src/modules/orders/orders.service.ts:787` |
| SEC-13 | Alta, local | Outros usuários locais podem ler e modificar arquivos de segredos | ACLs de `backend/.env` e `discord-content-bot/.env` |

## Evidências e impacto

### SEC-01 — Respostas privadas sem proibição explícita de cache

**Locais:** `backend/src/modules/auth/auth.controller.ts:160`, rotas privadas de dashboard/admin e configuração global em `backend/src/app.ts`.

Uma requisição local a `/auth/me`, com resolução do usuário simulada, retornou HTTP 200 com dados pessoais e sem `Cache-Control` ou `Pragma`. A busca no backend encontrou `no-store` somente no módulo de wiki/codex. Assim, respostas autenticadas não instruem explicitamente navegadores e intermediários a evitar armazenamento.

**Impacto e condição:** retenção indevida de dados privados em caches; exposição entre usuários depende das regras do proxy/CDN ou cache utilizado. Não foi demonstrado vazamento entre contas em produção. Cookies e CORS não substituem uma política explícita de cache. Direção de correção: aplicar `Cache-Control: private, no-store` às respostas sensíveis.

### SEC-02 — Segredos transitórios OAuth nos logs

**Locais:** `backend/src/app.ts:45`, `backend/src/modules/integrations/discord.controller.ts:145`.

O logger padrão do Fastify registra `request.url`, incluindo query string. A reprodução em `app.inject` registrou integralmente `/api/integrations/discord/callback?code=AUDIT_SYNTHETIC_CODE&state=AUDIT_SYNTHETIC_STATE`. A configuração de produção mantém logs no nível `info`, que inclui esse registro de entrada.

**Impacto e condição:** quem acessa logs passa a receber códigos OAuth e estados transitórios, ampliando a exposição. Código de uso único, prazo curto, segredo do cliente e validação de estado reduzem a possibilidade de exploração; não foi demonstrada tomada de conta apenas com esse log. Direção de correção: remover ou mascarar parâmetros sensíveis antes do registro.

### SEC-03 — Pseudonimização fraca dos endereços IP

**Locais:** `backend/src/modules/security/security-events.service.ts:45`, `backend/src/modules/security/token.service.ts:12`, `backend/src/modules/security/token.service.ts:16` e criação de sessões.

Os IPs são persistidos usando SHA-256 direto, sem segredo, por `hashOptionalValue`. Embora exista `SECURITY_EVENT_HMAC_KEY`, o caminho de gravação de `ipHash` não a utiliza. O espaço previsível de endereços permite testar candidatos offline e correlacionar o mesmo IP entre registros.

**Impacto e condição:** quem obtiver os registros pode recuperar candidatos de IP sem conhecer uma chave privada. Isso enfraquece a proteção de dados; não quebra tokens de sessão aleatórios, para os quais SHA-256 continua adequado. Direção de correção: HMAC com chave dedicada para identificadores de baixa entropia.

### SEC-04 — Reserva permanente por cadastro não confirmado

**Locais:** `backend/src/modules/auth/auth.service.ts:323`, `backend/prisma/schema.prisma:1083`, `backend/src/modules/security/data-retention.service.ts:5`.

O registro cria uma `PendingGameAccount` com `gameLogin` único antes de confirmar o e-mail. Novas tentativas para o mesmo nome são recusadas. Essa entidade não tem prazo de expiração e o processo de retenção não remove contas pendentes; a exclusão encontrada ocorre durante a ativação bem-sucedida.

**Impacto e condição:** alguém pode reservar nomes disponíveis usando cadastros que nunca confirma e impedir seu uso legítimo, além de acumular dados pendentes. Exige passar pelo reCAPTCHA e limites de cadastro; não afeta a senha de contas existentes. Direção de correção: política de expiração e recuperação segura dessas reservas.

### SEC-05 — Consultas com custo crescente

**Locais e variantes:**

- `backend/src/modules/dashboard/finance.service.ts:383` carrega todas as transações do período; em `:744`, a paginação ocorre com `Array.slice`. O teto de 366 dias limita o período, mas não a quantidade de linhas. O acesso exige chave administrativa de escopo financeiro.
- `backend/src/modules/discord-content/discord-content.schemas.ts:76` e `:83` não limitam o número da página. Os serviços em `discord-content.service.ts:85` e `:97` convertem isso em `skip/OFFSET` público.
- `backend/src/modules/ranking/ranking-season.service.ts:42` lê todos os baselines em cada consulta pública. A leitura de personagens tem teto de 5.000, mas os baselines não têm esse teto e não há cache nesse caminho.

**Impacto e condição:** com tabelas grandes e solicitações repetidas, esses caminhos podem consumir memória, CPU e conexões em excesso. Existem limites por IP, e o financeiro exige privilégio; não foi feita carga para afirmar indisponibilidade na implantação atual. Direção de correção: paginação e agregação no banco, limites de profundidade e cache apropriado para ranking público.

### SEC-06 — Enumeração de e-mails no cadastro

**Locais:** `backend/src/modules/auth/auth.service.ts:301`, `backend/src/modules/auth/auth.controller.ts:39` e `:52`.

Quando o e-mail já existe, o serviço retorna `pendingVerification` e o controller responde **200**. Para uma conta nova, responde **201**, com `user` e `discordRegistrationRequired`, podendo também emitir cookie de registro. A mensagem genérica não torna esses resultados indistinguíveis.

**Reprodução:** branches do controller com resultados simulados produziram `200 + pendingVerification` contra `201 + user`. A origem dessa diferença foi conferida no serviço. **Impacto:** descoberta de e-mails cadastrados para ataques direcionados. Exige acesso ao cadastro e um desafio reCAPTCHA válido; a consulta de um e-mail novo cria um cadastro pendente. Direção de correção: uniformizar os sinais observáveis do fluxo. A [OWASP descreve a enumeração por diferença de códigos HTTP](https://cheatsheetseries.owasp.org/cheatsheets/Authentication_Cheat_Sheet.html).

### SEC-07 — Rate limit contornável por saturação

**Locais:** `backend/src/modules/security/rate-limit.ts:29`, `:48`, `:81`.

Quando o mapa de 10.000 entradas enche, são removidos os registros que expiram primeiro, mesmo se ainda estiverem bloqueados. Um alvo bloqueado antes de novos registros de mesma duração expira antes deles e é removido. O teste existente cobre apenas um flood com janelas menores que a do alvo, deixando de cobrir esse caso.

**Reprodução:** um bucket bloqueado retornou `false`; após 10.000 chaves novas de 15 minutos, o mesmo bucket voltou a retornar `true`, antes de expirar. **Impacto e condição:** recuperação de tentativas em operações protegidas por esse mapa. Para alcançar a saturação pela API, é necessário distribuir tráfego ou preencher o mapa dentro dos outros limites; não é bypass imediato com uma chamada. O lock persistido da conta e o limite de tentativas por código permanecem barreiras adicionais. Os contadores também são locais ao processo e se multiplicam por número de instâncias. Direção de correção: armazenamento compartilhado e política que não descarte bloqueios ativos dessa forma.

### SEC-08 — Limite horário de reenvio incorreto

**Locais:** `backend/src/modules/auth/auth.service.ts:1038`, `:1044`, `:1079`.

O limite de envios por hora consulta somente tokens com `usedAt: null`. Cada novo envio marca os anteriores como usados, removendo justamente os registros necessários para contar o histórico da hora. A verificação do cooldown e a criação do novo token também não estão serializadas por usuário.

**Reprodução:** com relógio e banco simulados, o método enviou **7 e-mails em 7 minutos**, embora o limite configurado fosse **5 por hora**. Esse teste isola o serviço; a rota ainda tem seu limite independente de 5 solicitações por 15 minutos por e-mail/IP, que reduz a frequência externa, mas não implementa o teto horário prometido.

**Impacto:** envio excessivo, consumo da cota de e-mail e invalidação repetida de códigos legítimos por solicitações de reenvio sem autenticação. Direção de correção: contar todos os envios relevantes e reservar atomicamente a cota/cooldown.

### SEC-09 — Compensação não cobre falha final da transação

**Locais:** `backend/src/modules/security/password-synchronization.service.ts:35`, `:232`, `:300`, `:326` e `:332`.

O jogo é atualizado dentro de `runCompensatedUpdate`. A atualização do site ocorre em uma transação Prisma, mas o helper termina antes do COMMIT dessa transação. Se o callback terminar e o COMMIT falhar, o catch externo registra o erro sem compensar a senha do jogo. As revogações de sessões do site também podem sofrer rollback.

**Reprodução:** uma transação simulada executou o callback e falhou no COMMIT: `gamePasswordChanged=true`, `compensationAttempted=false`, resposta `PASSWORD_SYNC_FAILED`.

**Impacto e condição:** senhas divergentes, falha na recuperação e manutenção das sessões antigas do site em um rollback. Depende de falha concorrente/operacional do banco; não foi demonstrado que um visitante consiga causá-la diretamente. Direção de correção: tratar resultado de commit e reconciliação entre os bancos, incluindo estados ambíguos.

### SEC-10 — Corrida entre login e redefinição da senha

**Locais:** `backend/src/modules/auth/auth.service.ts:791`, `:845`, `:850`; `backend/src/modules/sessions/sessions.service.ts`.

O login verifica o hash obtido anteriormente e depois cria a sessão, sem compartilhar a trava/versão de credenciais usada pela troca de senha. Se uma redefinição for concluída entre essas etapas, ela revoga as sessões existentes, mas o login em andamento ainda pode criar uma sessão posterior usando a senha antiga.

**Reprodução:** a verificação da senha foi pausada; simulou-se o commit da redefinição e a revogação das sessões; ao liberar o login, uma nova sessão foi emitida. O resultado também ocorreu com a revogação de sessão única simulada: a nova sessão é criada depois dela.

**Impacto e condição:** um atacante que já conhece a senha antiga e acerta essa janela concorrente pode preservar acesso após a ação de recuperação. Não permite descobrir senhas nem ignorar o reCAPTCHA. Direção de correção: versão de credenciais ou serialização que vincule a emissão da sessão ao estado autenticado.

### SEC-11 — MD5 sem salt da mesma senha usada no site

**Locais:** `backend/src/modules/game-account/game-account.service.ts:58`, `backend/src/modules/security/password-synchronization.service.ts:73` e `:228`.

O site usa Argon2id, mas o cadastro e a sincronização também produzem `MD5(password)` para o legado. O mesmo segredo humano fica protegido por um hash rápido e sem salt nos bancos do jogo. O uso de MD5 foi confirmado no caminho de gravação, não apenas em testes ou código morto.

**Impacto e condição:** uma cópia/leitura indevida das tabelas do jogo permite ataques offline muito mais baratos contra a senha compartilhada com o site, inclusive de administradores se usarem esse fluxo. A robustez do hash do site não elimina a cópia fraca. Compatibilidade com o legado explica o desenho, mas não remove o risco. Direção de correção: planejar autenticação independente ou migração do legado. Referência: [armazenamento de senhas da OWASP](https://cheatsheetseries.owasp.org/cheatsheets/Password_Storage_Cheat_Sheet.html).

### SEC-12 — Premium permanece utilizável após estorno

**Locais:** `backend/src/modules/orders/orders.service.ts:787` e `:810`; `backend/src/modules/battle-pass/battle-pass.service.ts:924` e `:994`; `backend/src/modules/game-delivery/game-delivery.service.ts:263` e `:615`.

O estorno marca pagamento/pedido como `refunded` ou `chargeback` e registra necessidade de reconciliação, mas não revoga `BattlePassEntitlement.ACTIVE`. O resgate Premium consulta esse status, sem verificar novamente o pagamento original. As entregas do Passe são criadas sem `paymentId`, então o cancelamento de entregas por pagamento e a checagem final condicionada a esse campo não as bloqueiam.

**Reprodução:** o método real de reversão, com persistência simulada, deixou `paymentStatus=refunded`, `orderStatus=refunded` e `entitlementStatus=ACTIVE`. As operações executadas não atualizaram o entitlement. O caminho de novos resgates foi conferido no código.

**Impacto e condição:** depois de um estorno real e validamente assinado, o usuário pode continuar resgatando recompensas Premium até intervenção administrativa. A falha não depende de forjar a assinatura Woovi. A progressão da Escala já concedida também não é revertida nesse método; sua exposição adicional depende de a feature estar habilitada. Direção de correção: suspender direitos futuros e vincular/cancelar as entregas correspondentes na reversão. A recuperação de itens já entregues continua sendo uma questão distinta de reconciliação.

### SEC-13 — Permissões locais amplas nos segredos

**Locais:** `backend/.env` e `discord-content-bot/.env`, ACLs consultadas com `Get-Acl`.

Ambos os arquivos concedem `ReadAndExecute` a `BUILTIN\Usuários` e `Modify` a `AUTORIDADE NT\Usuários autenticados`, além das permissões esperadas de administrador/SYSTEM. Eles contêm configurações de credenciais de bancos e integrações. Os valores foram omitidos desta auditoria.

**Impacto e condição:** outro usuário/processo que opere sob uma conta local abrangida por esses grupos pode ler segredos e modificar configurações. Isso pode permitir acesso às integrações ou alteração de sua operação, conforme o alcance real das credenciais. Exige acesso local à máquina; as ACLs da implantação não foram verificadas. `.gitignore` evita inclusão acidental no Git, mas não restringe acesso ao arquivo. Direção de correção: ACLs mínimas por identidade de serviço/operador e armazenamento apropriado de segredos.

## Pontos adicionais, sem classificá-los como exploração confirmada

- **TLS do banco do jogo:** `backend/src/config/env.ts:284` permite produção com `GF_DB_SSL=false` em host público emitindo apenas aviso. A configuração local consultada está com SSL habilitado, portanto não há evidência de tráfego atual sem criptografia. É uma possibilidade de configuração insegura a eliminar.
- **Autenticação administrativa:** não foi encontrado MFA/reautenticação recente no fluxo de login e emissão de chaves administrativas. Há allowlist de emissores, escopos, expiração, CSRF e códigos operacionais em ações sensíveis. MFA e reautenticação fortaleceriam a proteção contra roubo de senha/sessão; sua ausência isolada não foi contada como bypass.
- **Validação automatizada:** o workflow encontrado executa varredura de segredos, mas não a suíte de testes. Quatro testes do frontend ainda esperam reCAPTCHA v3/`recaptchaV3.ts`, enquanto o código usa v2. São lacunas de manutenção e prevenção de regressões, não prova de que o v2 atual seja contornável.

## Verificações concluídas

| Verificação | Resultado |
| --- | --- |
| npm audit — frontend | 0 vulnerabilidades reportadas |
| npm audit — backend | 0 vulnerabilidades reportadas |
| npm audit — bot | 0 vulnerabilidades reportadas |
| Testes selecionados do backend, sem banco real | 51 passaram, 0 falharam |
| Testes do bot | 27 passaram, 0 falharam |
| Testes do frontend | 52 passaram, 4 falharam por expectativas antigas do reCAPTCHA |
| Reproduções locais | enumeração, evicção de rate limit, contador de e-mails, estorno Premium, falha de COMMIT, corrida de login, ausência de no-store e log OAuth |
| Busca de padrões de segredos em texto versionado | nenhum dos padrões pesquisados encontrado |
| Histórico de caminhos `.env`/chaves pesquisados | nenhuma entrada encontrada |

Não foi identificado, nos caminhos examinados, um SQL injection, sink de HTML não sanitizado no frontend, forja de evento financeiro aceito ou acesso administrativo anônimo. Há consultas parametrizadas, tokens aleatórios armazenados por hash, validação de origem/CSRF, controle de escopo de chaves e verificação RSA dos eventos financeiros. Esses controles coexistem com os achados acima.

**Alterações desta tarefa:** somente a criação deste relatório. Código, dependências, configurações, credenciais e bancos não receberam correções. O arquivo não versionado `.claude/settings.local.json` já estava presente antes da auditoria e não foi alterado.
