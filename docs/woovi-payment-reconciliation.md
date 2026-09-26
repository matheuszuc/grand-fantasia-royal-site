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

### Fases F e G

Ficam no PR 2: polling, cron geral e observabilidade do webhook. Só ativar
depois das fases B a E.

Configurar no painel da Woovi o webhook `https://<DOMINIO_PUBLICO>/webhooks/woovi`
para o evento `OPENPIX:CHARGE_COMPLETED`. A assinatura RSA
(`x-webhook-signature`, `WOOVI_WEBHOOK_PUBLIC_KEY`) continua obrigatória.
