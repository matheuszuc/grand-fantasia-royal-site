# GF Royal Discord Content Bot

Processo Node.js standalone e somente leitura que espelha os 8 canais de anuncios/eventos e o canal de videos para o site. Ele nao faz parte do processo do backend.

## Configurar no Discord Developer Portal

1. Acesse <https://discord.com/developers/applications>, crie uma aplicacao e adicione um bot.
2. Em **Bot > Privileged Gateway Intents**, habilite **Message Content Intent**.
3. Gere/copiei o token do bot para `DISCORD_BOT_TOKEN`. Nunca o versione.
4. Em **OAuth2 > URL Generator**, selecione o escopo `bot`. Conceda apenas **View Channels** e **Read Message History**.
5. Convide o bot e confirme que ele ve somente os nove canais configurados. O bot nao precisa e nao deve receber permissao de enviar mensagens.
6. No Discord, ative o modo desenvolvedor, clique com o botao direito em cada canal e copie seu ID para a variavel correspondente de `.env`.

## Configuracao

Copie `.env.example` para `.env` e preencha:

- `DISCORD_BOT_TOKEN`
- `DISCORD_GUILD_ID` (obrigatorio; ID do servidor correto, copiado pelo modo desenvolvedor do Discord)
- `DISCORD_CONTENT_ALLOWED_AUTHOR_IDS`, `DISCORD_CONTENT_ALLOWED_ROLE_IDS` e `DISCORD_CONTENT_ALLOWED_WEBHOOK_IDS` (opcionais; listas de IDs separadas por virgula). Ausentes ou todas vazias, qualquer mensagem do guild correto nos nove canais configurados pode ser processada, confiando nas permissoes de postagem dos canais no Discord. Preencher qualquer lista reativa o filtro adicional: autor ou cargo autorizado para usuarios, lista de webhooks para webhooks; bots comuns continuam rejeitados nesse modo.
- `DISCORD_ANNOUNCEMENT_PT_BR_CHANNEL_ID`, `DISCORD_ANNOUNCEMENT_EN_US_CHANNEL_ID`, `DISCORD_ANNOUNCEMENT_ES_CHANNEL_ID`, `DISCORD_ANNOUNCEMENT_FR_CHANNEL_ID`
- `DISCORD_EVENT_PT_BR_CHANNEL_ID`, `DISCORD_EVENT_EN_US_CHANNEL_ID`, `DISCORD_EVENT_ES_CHANNEL_ID`, `DISCORD_EVENT_FR_CHANNEL_ID`
- `DISCORD_VIDEO_CHANNEL_ID`
- `SITE_DISCORD_CONTENT_WEBHOOK_URL` (por exemplo, `https://api.seudominio.com/webhooks/discord-content`)
- `SITE_BACKEND_ORIGIN`, contendo somente a origem oficial esperada (protocolo, host e
  porta, por exemplo `https://api.seudominio.com`). O bot exige correspondencia exata;
  HTTP so e aceito para loopback no desenvolvimento.
- `DISCORD_CONTENT_WEBHOOK_SECRET`, igual ao segredo configurado no backend, com no minimo 16 caracteres
- `CHECKPOINT_FILE` e `LOG_FILE` (opcionais)
- `WEBHOOK_MAX_RETRIES`, `WEBHOOK_RETRY_BASE_MS`, `WEBHOOK_RETRY_MAX_MS` e
  `SHUTDOWN_TIMEOUT_MS` (opcionais e limitados a faixas seguras)

Na primeira execucao, cada canal sem checkpoint e lido integralmente da mensagem mais antiga para a mais nova. Depois, o arquivo de checkpoint permite buscar somente mensagens posteriores. O checkpoint e salvo atomicamente e so avanca depois da confirmacao do backend.

### Protecao dos segredos locais

O processo Node.js precisa ler o token do Discord e o Bearer do webhook em texto plano. Por isso, alem de nunca versionar o `.env`, restrinja sua ACL ao usuario que executa o bot:

```cmd
icacls .env /inheritance:r /grant:r "%USERNAME%:F"
```

Em Linux/VPS, use `chmod 600 .env` e mantenha o arquivo pertencente ao usuario de servico. Antes de levar o bot para producao na VPS, planeje migrar esses valores para um gerenciador de segredos, como credenciais do systemd (`LoadCredential=`), Vault ou servico equivalente.

## Rodar e testar

Requer Node.js 20 ou mais recente.

```bash
npm ci
npm test
npm start
```

Rode localmente primeiro e confira os logs e o conteudo importado no site antes de instalar na VPS.

## Instalar via systemd na VPS

1. Copie esta pasta para `/opt/gf-royal-discord-content-bot` e atribua-a a um usuario de servico sem login, como `gfroyal`.
2. Execute `npm ci --omit=dev` na pasta e crie o `.env` com permissao restrita (`chmod 600 .env`).
3. Copie `gf-royal-discord-content.service` para `/etc/systemd/system/`.
4. Ajuste `User`, `WorkingDirectory` e `ExecStart` se os caminhos da VPS forem diferentes.
5. Ative o processo:

```bash
sudo systemctl daemon-reload
sudo systemctl enable --now gf-royal-discord-content
sudo systemctl status gf-royal-discord-content
journalctl -u gf-royal-discord-content -f
```

O log estruturado tambem e gravado no caminho definido por `LOG_FILE` e tem rotacao automatica por tamanho: 10 MiB por arquivo, mantendo ate cinco arquivos anteriores (`.1` a `.5`). Edicoes e exclusoes emitidas pelo Discord enquanto o bot esta conectado sao encaminhadas ao backend. Mensagens novas criadas durante uma indisponibilidade sao recuperadas na retomada; edicoes ou exclusoes de mensagens antigas ja checkpointadas durante esse periodo nao aparecem na busca incremental da API do Discord e nao podem ser detectadas automaticamente.

Em `SIGINT`/`SIGTERM`, o bot para de aceitar novos trabalhos, aguarda as filas por canal,
o checkpoint e o log serem drenados, limitado por `SHUTDOWN_TIMEOUT_MS`. Respostas 429
respeitam o maior valor entre `Retry-After` e o backoff exponencial com jitter, limitado
por `WEBHOOK_RETRY_MAX_MS`.
