# Banco Inter Pix — operação e rollout

## Pré-requisitos

- Conta Inter Empresas PJ (a API não é oferecida a PF/MEI).
- Integração criada no Internet Banking em **Soluções para sua empresa > Nova Integração**.
- Permissões `cob.write`, `cob.read`, `pix.read`, `webhook.write` e `webhook.read`.
- ClientId, ClientSecret, certificado cliente, chave privada e chave Pix ativa.

O backend usa somente a documentação oficial atual do Inter. Produção usa
`https://cdpj.partners.bancointer.com.br`; sandbox usa
`https://cdpj-sandbox.partners.uatinter.co`. O token é obtido em
`POST https://cdpj.partners.bancointer.com.br/oauth/v2/token` por OAuth2
client credentials e mTLS. Ele fica apenas em memória, é compartilhado entre
requisições concorrentes e renovado antes dos 60 minutos de validade.

## Endpoints usados

- `PUT /pix/v2/cob/{txid}`: cria a cobrança imediata com txid estável (26–35 caracteres alfanuméricos).
- `GET /pix/v2/cob/{txid}`: consulta e reconcilia a cobrança.
- `PUT /pix/v2/webhook/{chave}`: registra a URL HTTPS do webhook para a chave Pix.
- `POST /webhooks/inter/pix`: callback público do site.

O callback é somente um gatilho. Antes de aprovar, o backend consulta a cobrança
via GET autenticado com OAuth2+mTLS e confere txid, provider, moeda e valor. Assim,
o corpo público do webhook nunca é autoridade financeira.

## Segredos e certificado na VPS

Monte os arquivos fora do checkout e fora de qualquer raiz servida pelo Nginx:

```text
/etc/gf-royal/inter/client.crt
/etc/gf-royal/inter/client.key
```

O diretório deve pertencer ao usuário do backend com modo `0700`; certificado e
chave devem ter modo `0400` ou `0600`. Não copie os arquivos para a imagem pública,
`public`, assets, banco, logs ou Git. Configure alerta antes da validade anual do
certificado e substitua os arquivos por volume/secret, reiniciando o backend.

Variáveis necessárias estão documentadas em `backend/.env.example`. Em produção,
`PAYMENT_PROVIDER=inter` falha o startup se credenciais, arquivos legíveis, chave
Pix, URLs HTTPS ou webhook estiverem ausentes. Nunca prefixe segredos com `VITE_`.

## Webhook

Defina `INTER_WEBHOOK_URL=https://SEU_DOMINIO/webhooks/inter/pix` e execute uma vez:

```bash
npm run payments:inter:webhook
```

Não execute o registro a cada startup. A rota não usa sessão/CSRF. O proxy deve
encaminhar POST e, quando possível, validar o certificado de origem/mTLS do Inter.
`INTER_WEBHOOK_SECRET` pode adicionar um segredo compartilhado no proxy por meio do
header `x-inter-webhook-secret`; independentemente dele, o backend sempre faz a
confirmação autoritativa no Inter.

## Reconciliação, idempotência e rollback

`npm run payments:inter:reconcile` consulta no máximo 50 pagamentos pendentes das
últimas 48 horas. O txid é derivado do UUID do Payment por SHA-256, sem PII, e é
único no banco. Uma falha ambígua de PUT leva à consulta do mesmo txid; nunca à
criação de outra cobrança nem a fallback automático no Asaas.

Rollout recomendado:

1. publicar mantendo `PAYMENT_PROVIDER=asaas`;
2. instalar segredos/certificados, registrar webhook e testar no sandbox;
3. validar cobrança controlada e só então definir `PAYMENT_PROVIDER=inter`;
4. manter `/webhooks/asaas` para pagamentos históricos pendentes.

Rollback: volte `PAYMENT_PROVIDER=asaas` e reinicie. Isso afeta apenas novas
cobranças; registros Inter continuam identificados como Inter e os históricos
Asaas não são reinterpretados.

Nunca compartilhe ClientSecret, token, chave privada, certificado, CPF completo ou
Pix Copia e Cola em logs/tickets. Testes automatizados devem usar transporte mockado;
nenhuma transação real é executada automaticamente.
