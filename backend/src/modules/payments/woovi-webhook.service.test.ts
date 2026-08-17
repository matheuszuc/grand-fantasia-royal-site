import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { buildApp } from "../../app.js";
import { ordersService } from "../orders/orders.service.js";
import { calculateWooviHmac, WooviWebhookService } from "./woovi-webhook.service.js";

const SECRET = "woovi-webhook-secret-for-tests";
const CORRELATION_ID = "11111111-1111-4111-8111-111111111111";
const TRANSACTION_ID = "woovi-transaction-1";

function replaceMethod(target: Record<string, unknown>, name: string, replacement: unknown) {
  const original = target[name];
  target[name] = replacement;
  return () => {
    target[name] = original;
  };
}

function completedPayload() {
  return JSON.stringify({
    event: "woovi:CHARGE_COMPLETED",
    charge: {
      correlationID: CORRELATION_ID,
      transactionID: TRANSACTION_ID,
      status: "COMPLETED",
      value: 5000
    }
  });
}

test("webhook com HMAC invalido e rejeitado antes de consultar pagamentos", async () => {
  const service = new WooviWebhookService(() => SECRET);
  let findPaymentCalls = 0;
  const restoreFindPayment = replaceMethod(
    prisma.payment as unknown as Record<string, unknown>,
    "findFirst",
    async () => {
      findPaymentCalls += 1;
      return null;
    }
  );

  try {
    await assert.rejects(
      service.handle(completedPayload(), "assinatura-invalida"),
      (error: any) => error.statusCode === 401 && error.code === "WOOVI_WEBHOOK_INVALID"
    );
    assert.equal(findPaymentCalls, 0);
  } finally {
    restoreFindPayment();
    mock.restoreAll();
  }
});

test("webhook HMAC valido aprova pela logica compartilhada e duplicata nao credita novamente", async () => {
  const service = new WooviWebhookService(() => SECRET);
  const rawPayload = completedPayload();
  const signature = calculateWooviHmac(rawPayload, SECRET);
  let createCalls = 0;

  const restores = [
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "create", async () => {
      createCalls += 1;
      if (createCalls > 1) throw { code: "P2002" };
      return {};
    }),
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "update", async () => ({})),
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "updateMany", async () => ({ count: 0 })),
    replaceMethod(prisma.payment as unknown as Record<string, unknown>, "findFirst", async () => ({
      id: "22222222-2222-4222-8222-222222222222",
      orderId: CORRELATION_ID,
      provider: "woovi",
      providerTxid: TRANSACTION_ID,
      amountCents: 5000,
      currency: "BRL"
    }))
  ];
  const approve = mock.method(ordersService, "approvePaymentFromVerifiedWebhook", async () => ({
    alreadyApproved: false,
    paymentId: "22222222-2222-4222-8222-222222222222",
    orderId: CORRELATION_ID
  }));

  try {
    const first = await service.handle(rawPayload, signature, "request-1");
    const duplicate = await service.handle(rawPayload, signature, "request-2");

    assert.deepEqual(first, { accepted: true, approved: true, alreadyApproved: false });
    assert.deepEqual(duplicate, { accepted: true, duplicate: true });
    assert.equal(createCalls, 2);
    assert.equal(approve.mock.callCount(), 1);
    const approvalInput = approve.mock.calls[0]?.arguments[0];
    assert.ok(approvalInput);
    assert.equal(approvalInput.providerPaymentId, CORRELATION_ID);
    assert.equal(approvalInput.providerEventId, TRANSACTION_ID);
  } finally {
    for (const restore of restores.reverse()) restore();
    mock.restoreAll();
  }
});

test("rota preserva o JSON bruto para HMAC e aceita ping oficial assinado", async () => {
  const originalSecret = env.WOOVI_WEBHOOK_HMAC_SECRET;
  env.WOOVI_WEBHOOK_HMAC_SECRET = SECRET;
  const app = await buildApp();
  const rawPayload = JSON.stringify({
    data_criacao: "2026-08-17T10:00:00.000Z",
    event: "OPENPIX:CHARGE_COMPLETED"
  });

  try {
    const valid = await app.inject({
      method: "POST",
      url: "/webhooks/woovi",
      headers: {
        "content-type": "application/json",
        "x-openpix-signature": calculateWooviHmac(rawPayload, SECRET)
      },
      payload: rawPayload
    });
    assert.equal(valid.statusCode, 200);
    assert.equal(valid.json().test, true);

    const invalid = await app.inject({
      method: "POST",
      url: "/webhooks/woovi",
      headers: {
        "content-type": "application/json",
        "x-openpix-signature": "invalida"
      },
      payload: rawPayload
    });
    assert.equal(invalid.statusCode, 401);
  } finally {
    await app.close();
    env.WOOVI_WEBHOOK_HMAC_SECRET = originalSecret;
    mock.restoreAll();
  }
});
