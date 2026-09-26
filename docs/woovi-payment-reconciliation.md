# Reconciliação de pagamentos Woovi (webhook perdido)

Quando o webhook `POST /webhooks/woovi` não chega, um Pix pago na Woovi fica
`pending_payment` / `pending` no Royal. Este documento cobre a reconciliação
**administrativa**, feita pedido a pedido.

A única fonte de verdade financeira é uma consulta autenticada à Woovi feita na hora.
`ACTIVE`, `EXPIRED` e qualquer divergência nunca aprovam nada.

## Endpoints (API key com scope `payments_reconcile`)

| Método | Rota | Efeito |
|---|---|---|
| GET | `/admin/orders/:orderNumber/woovi-status` | Somente leitura: estado local + status ao vivo na Woovi (`transactionID`, valor). |
| GET | `/admin/orders/:orderNumber/manual-credit-candidates` | Somente leitura: auditorias `ADMIN_GAME_CREDIT_AP` bem-sucedidas da conta GF vinculada, criadas após o pedido. |
| POST | `/admin/orders/:orderNumber/reconcile` | **Fluxo normal**: aprova e entrega o AP via `GameDelivery CREDIT_AP`. |
| POST | `/admin/orders/:orderNumber/reconcile-manual-delivery` | **Perigoso**: o AP já foi creditado a mão. Aprova, cria carteira, `RewardDelivery` terminal e Escala, **sem** `GameDelivery`. |

As escritas usam `adminWriteRateLimit` e exigem `confirmationCode`
(`ADMIN_RESET_CONFIRMATION_CODE`). A rota manual também exige:

- `highValueConfirmationCode`;
- `confirmOrderNumber` igual ao pedido;
- `acknowledgement: "AP_ALREADY_CREDITED_MANUALLY"`.

### O que é verificado na Woovi (as duas rotas)

- status `COMPLETED`;
- `correlationID` **ecoado pela Woovi** igual ao `Order.id`;
- `transactionID` igual ao `expectedTransactionId` informado pelo operador e ao `providerTxid` salvo, quando existir;
- valor em centavos igual ao do pedido e do pagamento;
- moeda `BRL`.

### Proteções contra AP em dobro

- **`/reconcile` recusa com 409** se existir um crédito manual compatível: mesma conta GF, `apAmount = rewardAmount`, criado após o pedido e ainda não consumido. O operador precisa usar a rota manual ou declarar esse ID em `acknowledgedManualCreditAuditIds`.
- **A rota manual nunca chama `createCreditApDeliveryTx` nem `processDeliveryById`.**
- **Cada auditoria só vale para um pedido.** `manualCreditAuditId` é reservado em `idempotency_keys` (`scope = manual_credit_audit_claim`, `expiresAt = null`, unique `scope+key`). Não houve migration.
- **Os dois caminhos não se somam.** Eles usam as mesmas chaves `wallet_credit:<paymentId>` e `reward_delivery:<paymentId>` e o mesmo `FOR UPDATE` em `payments`/`orders`. O pagamento aprovado por um deles vira no-op, ou 409, no outro.

## Rollout seguro

### Fase A — deploy do PR 1

Emitir uma API key com scope `payments_reconcile`. Não reutilizar `orders_read`.

### Fase B — haya · `SU-MUHKMCH6-HABKXG` · AP JÁ ENTREGUE

1. `GET /admin/orders/SU-MUHKMCH6-HABKXG/woovi-status` deve mostrar:
   - `woovi.status = COMPLETED`;
   - `transactionID = 78c6087dc9a049f89a86bae60a3d7aaa`;
   - `amountCents = 1000`;
   - `gameLogin = haya`.
2. `GET /admin/orders/SU-MUHKMCH6-HABKXG/manual-credit-candidates` deve listar a auditoria de `2026-09-25 23:53:40` com `apAmount = 1000` e `claimedByOrderId = null`. Copie o `auditId`.
3. Enviar:

   ```http
   POST /admin/orders/SU-MUHKMCH6-HABKXG/reconcile-manual-delivery
   {
     "expectedTransactionId": "78c6087dc9a049f89a86bae60a3d7aaa",
     "manualCreditAuditId": "<auditId do passo 2>",
     "confirmOrderNumber": "SU-MUHKMCH6-HABKXG",
     "acknowledgement": "AP_ALREADY_CREDITED_MANUALLY",
     "confirmationCode": "…",
     "highValueConfirmationCode": "…"
   }
   ```

   A resposta deve ter `gameDeliveryCreated: false`.

### Fase C — drugdrug · `SU-MUHM8AA7-G2TNDH` · AP JÁ ENTREGUE

Mesmo procedimento da Fase B, com:

- `transactionID = 68ef3ae0d54441df8364df5db6bab17b`;
- `amountCents = 5000`;
- auditoria de `2026-09-26 00:00:06` com `apAmount = 5300`.

### Fase D — conferência (somente leitura)

Para cada um dos dois pedidos:

- `payments.status = approved` e `orders.status = paid`;
- 1 `wallet_transactions` do tipo `credit_purchase`, `posted`, com `amount = rewardAmount`;
- 1 `reward_deliveries` com `status = delivered`;
- 1 `user_reward_cycle_progress_events` com `amountUp = rewardAmount`;
- **0** `game_deliveries` para o `order_id`;
- auditoria `ADMIN_WOOVI_PAYMENT_RECONCILED_MANUAL_DELIVERY` com `deliveryMode = manual_precredited`.

### Fase E — lucasb09 · `SU-MU9TZ7F0-YWJUZ8` · fluxo NORMAL

1. `GET .../woovi-status` deve mostrar `COMPLETED`, `transactionID = d86f47e97886440c8db46eaec7b70a63` e `amountCents = 1500`.
2. `GET .../manual-credit-candidates` deve vir **vazio**. Se aparecer algo, pare e investigue.
3. Enviar:

   ```http
   POST /admin/orders/SU-MU9TZ7F0-YWJUZ8/reconcile
   { "expectedTransactionId": "d86f47e97886440c8db46eaec7b70a63", "confirmationCode": "…" }
   ```

4. Confirmar:
   - 1 `game_deliveries` `CREDIT_AP` com 1600 AP entregue **uma vez**;
   - Escala +1600;
   - pedido `paid`.

### Fase F — fallback automático (PR 2)

Só depois das fases B a E:

1. **Deploy do PR 2.** O polling do modal Pix entra junto. Ele chama o backend, e o
   backend consulta a Woovi usando a mesma trava de crédito manual.
2. **Ativar o cron geral:** `WOOVI_PAYMENT_RECONCILE_CRON_EXPRESSION="*/5 * * * *"`
   (vazio = desativado; o padrão é vazio). `WOOVI_PAYMENT_RECONCILE_BATCH_SIZE`
   tem padrão 10.
3. **Acompanhar nos logs** `woovi payment reconciliation finished {...}`:
   - `approved` / `alreadyApproved`: pedidos reconciliados;
   - `blockedManualCredit` > 0: pedido com AP já creditado a mão. Nada é entregue; o
     operador precisa usar a rota manual;
   - `mismatches` / `providerFailures`: investigar.

**O que o cron considera:**

- consulta apenas `Payment.provider = woovi` com status `pending`, `processing` ou
  `expired`, e `Order` em `pending_payment` ou `expired`;
- somente pedidos com 2 min a 14 dias de idade;
- usa backoff exponencial por pedido e um lease global em `idempotency_keys`;
- pedidos `BATTLE_PASS_PREMIUM` ficam de fora, porque já têm o cron próprio;
- só `COMPLETED` aprova. `ACTIVE`, `EXPIRED`, desconhecido ou erro não entregam nada.

**Trava de crédito manual:** vale em todos os caminhos automáticos (webhook,
polling do usuário e cron). Se existir `ADMIN_GAME_CREDIT_AP` compatível ainda não
consumido, a aprovação é bloqueada. Isso é auditado uma vez por pagamento em
`PAYMENT_AUTO_APPROVE_BLOCKED_MANUAL_CREDIT`.

### Fase G — webhook na Woovi

- URL pública esperada: `https://<DOMINIO_PUBLICO>/webhooks/woovi` (POST, HTTPS).
- Evento: `OPENPIX:CHARGE_COMPLETED`. Também são aceitos:
  - `WOOVI:CHARGE_COMPLETED`;
  - `PIX_TRANSACTION_REFUND_SENT_CONFIRMED`;
  - `OPENPIX:DISPUTE_ACCEPTED`.
- A assinatura RSA continua obrigatória: `x-webhook-signature` (RSA-SHA256) verificada
  com `WOOVI_WEBHOOK_PUBLIC_KEY`. Webhook sem assinatura é rejeitado com 401.
- Diagnóstico: `GET /admin/orders/woovi-webhook-stats` (scope `payments_reconcile`).
  - `received = 0` por muito tempo: a Woovi não está chamando a URL. Verifique a URL
    no painel, o DNS, o proxy e o firewall.
  - `invalid_signature` crescendo: a chave pública no `.env` não corresponde à conta Woovi.
  - Também são contados `payment_not_found`, `amount_mismatch`,
    `transaction_mismatch`, `manual_credit_blocked`, `processed` e `duplicate`.
- Cada requisição gera uma linha `[woovi-webhook] { outcome, event, correlationID,
  requestId }`, sem payload, assinatura ou segredos. Os contadores ficam em memória e
  são zerados a cada restart do processo.
