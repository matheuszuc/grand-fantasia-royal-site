import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import test, { mock } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { buildApp } from "../../app.js";
import { ordersService } from "../orders/orders.service.js";
import { WooviWebhookService, webhookEnvelopeSchema } from "./woovi-webhook.service.js";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PUBLIC_KEY_PEM = publicKey.export({ type: "spki", format: "pem" }).toString();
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

function registrationPingPayload() {
  return JSON.stringify({
    data_criacao: "2026-08-17T10:00:00.000Z",
    event: "OPENPIX:CHARGE_COMPLETED"
  });
}

function refundPayload() {
  return JSON.stringify({
    event: "PIX_TRANSACTION_REFUND_SENT_CONFIRMED",
    refundTransaction: {
      value: 5000,
      endToEndId: "D-refund-1",
      status: "CONFIRMED",
      partial: false
    },
    originalTransaction: {
      transactionID: TRANSACTION_ID,
      endToEndId: "E-original-1"
    }
  });
}

function disputePayload() {
  return JSON.stringify({
    event: "OPENPIX:DISPUTE_ACCEPTED",
    dispute: {
      status: "ACCEPTED",
      endToEndId: "E-original-1",
      value: 5000
    }
  });
}

function signPayload(rawPayload: string) {
  const signer = createSign("RSA-SHA256");
  signer.update(rawPayload, "utf8");
  signer.end();
  return signer.sign(privateKey, "base64");
}

test("ping de cadastro sem charge e sem assinatura e aceito antes de existir chave publica", async () => {
  const service = new WooviWebhookService(() => undefined);

  assert.deepEqual(await service.handle(registrationPingPayload(), undefined), {
    accepted: true,
    ignored: true,
    test: true
  });
});

test("webhook com assinatura RSA invalida e rejeitado antes de consultar pagamentos", async () => {
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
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

test("webhook com charge sem assinatura continua rejeitado", async () => {
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);

  await assert.rejects(
    service.handle(completedPayload(), undefined),
    (error: any) => error.statusCode === 401 && error.code === "WOOVI_WEBHOOK_INVALID"
  );
});

test("allowlist de eventos exige nome exato e nao aceita sufixos", async () => {
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const malicious = completedPayload().replace("woovi:CHARGE_COMPLETED", "evil:CHARGE_COMPLETED");
  const result = await service.handle(malicious, signPayload(malicious));
  assert.deepEqual(result, { accepted: true, ignored: true });
});

test("webhook com assinatura RSA valida aprova pela logica compartilhada e duplicata nao credita novamente", async () => {
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const rawPayload = completedPayload();
  const signature = signPayload(rawPayload);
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
    })),
    // Trava de credito manual: pedido sem conta vinculada => nenhuma candidata.
    replaceMethod(prisma.order as unknown as Record<string, unknown>, "findUnique", async () => ({
      id: CORRELATION_ID, userId: "33333333-3333-4333-8333-333333333333", createdAt: new Date(), rewardAmount: 5300, rewardType: "ROYAL_COIN"
    })),
    replaceMethod(prisma.gameAccount as unknown as Record<string, unknown>, "findFirst", async () => null)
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

test("refund confirmado e disputa aceita usam os nomes oficiais e bloqueiam a entrega via reversao compartilhada", async () => {
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const restores = [
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "create", async () => ({})),
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "update", async () => ({})),
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "updateMany", async () => ({ count: 0 })),
    replaceMethod(prisma.payment as unknown as Record<string, unknown>, "findMany", async () => [{
      id: "22222222-2222-4222-8222-222222222222"
    }])
  ];
  const reverse = mock.method(ordersService, "reversePaymentFromVerifiedWebhook", async (input: { kind: "refund" | "chargeback" }) => ({
    alreadyReversed: false,
    targetStatus: input.kind === "refund" ? "refunded" : "chargeback",
    requiresManualReconciliation: true
  }));

  try {
    const refund = refundPayload();
    const dispute = disputePayload();
    const refundResult = await service.handle(refund, signPayload(refund));
    const disputeResult = await service.handle(dispute, signPayload(dispute));

    assert.equal((refundResult as any).reversed, true);
    assert.equal((disputeResult as any).reversed, true);
    assert.equal(reverse.mock.callCount(), 2);
    assert.equal(reverse.mock.calls[0]?.arguments[0].kind, "refund");
    assert.equal(reverse.mock.calls[1]?.arguments[0].kind, "chargeback");
  } finally {
    for (const restore of restores.reverse()) restore();
    mock.restoreAll();
  }
});

test("webhook com charge adulterado apos assinatura RSA e rejeitado", async () => {
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const originalPayload = completedPayload();
  const alteredPayload = originalPayload.replace("5000", "5001");

  await assert.rejects(
    service.handle(alteredPayload, signPayload(originalPayload)),
    (error: any) => error.statusCode === 401 && error.code === "WOOVI_WEBHOOK_INVALID"
  );
});

test("rota aceita ping de cadastro sem assinatura ou com assinatura invalida", async () => {
  const originalPublicKey = env.WOOVI_WEBHOOK_PUBLIC_KEY;
  env.WOOVI_WEBHOOK_PUBLIC_KEY = PUBLIC_KEY_PEM;
  const app = await buildApp();
  const rawPayload = registrationPingPayload();

  try {
    const withoutSignature = await app.inject({
      method: "POST",
      url: "/webhooks/woovi",
      headers: { "content-type": "application/json" },
      payload: rawPayload
    });
    assert.equal(withoutSignature.statusCode, 200);
    assert.equal(withoutSignature.json().test, true);

    const invalid = await app.inject({
      method: "POST",
      url: "/webhooks/woovi",
      headers: {
        "content-type": "application/json",
        "x-webhook-signature": "invalida"
      },
      payload: rawPayload
    });
    assert.equal(invalid.statusCode, 200);
    assert.equal(invalid.json().test, true);
  } finally {
    await app.close();
    env.WOOVI_WEBHOOK_PUBLIC_KEY = originalPublicKey;
    mock.restoreAll();
  }
});

test("estorno que casa com mais de um pagamento nao altera nada e registra evento (fail closed)", async () => {
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const lookups: unknown[] = [];
  const audits: Array<Record<string, unknown>> = [];
  const restores = [
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "create", async () => ({})),
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "update", async () => ({})),
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "updateMany", async () => ({ count: 0 })),
    replaceMethod(prisma.payment as unknown as Record<string, unknown>, "findMany", async (args: unknown) => {
      lookups.push(args);
      return [{ id: "22222222-2222-4222-8222-222222222222" }, { id: "33333333-3333-4333-8333-333333333333" }];
    }),
    replaceMethod(prisma.paymentAuditLog as unknown as Record<string, unknown>, "create", async ({ data }: { data: Record<string, unknown> }) => {
      audits.push(data);
      return data;
    })
  ];
  const reverse = mock.method(ordersService, "reversePaymentFromVerifiedWebhook", async () => ({}));

  try {
    const refund = refundPayload();
    const result = await service.handle(refund, signPayload(refund));
    assert.deepEqual(result, { accepted: true, ignored: true, reason: "ambiguous_payment_match" });
    assert.equal(reverse.mock.callCount(), 0);
    assert.equal(audits.length, 1);
    assert.equal(audits[0]?.eventType, "PAYMENT_REVERSAL_AMBIGUOUS_MATCH");
    // Primeiro nivel consultado: transactionID original da transacao.
    const first = lookups[0] as { where: Record<string, unknown> };
    assert.equal(first.where.providerTxid, JSON.parse(refund).originalTransaction.transactionID);
  } finally {
    for (const restore of restores.reverse()) restore();
    mock.restoreAll();
  }
});

test("estorno prioriza o transactionID original: um unico pagamento nele decide, sem consultar o OR amplo", async () => {
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const lookups: Array<{ where: Record<string, unknown> }> = [];
  const restores = [
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "create", async () => ({})),
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "update", async () => ({})),
    replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "updateMany", async () => ({ count: 0 })),
    replaceMethod(prisma.payment as unknown as Record<string, unknown>, "findMany", async (args: { where: Record<string, unknown> }) => {
      lookups.push(args);
      return [{ id: "22222222-2222-4222-8222-222222222222" }];
    })
  ];
  const reverse = mock.method(ordersService, "reversePaymentFromVerifiedWebhook", async () => ({}));

  try {
    const refund = refundPayload();
    await service.handle(refund, signPayload(refund));
    assert.equal(lookups.length, 1);
    assert.equal(lookups[0]?.where.OR, undefined);
    assert.equal(reverse.mock.calls[0]?.arguments[0]?.paymentId, "22222222-2222-4222-8222-222222222222");
  } finally {
    for (const restore of restores.reverse()) restore();
    mock.restoreAll();
  }
});

test("schema do webhook descarta campos desconhecidos (.strip) e a assinatura segue sobre o corpo bruto", async () => {
  const parsed = webhookEnvelopeSchema.parse({
    event: "OPENPIX:CHARGE_COMPLETED",
    extra: "x",
    charge: { correlationID: CORRELATION_ID, transactionID: TRANSACTION_ID, status: "COMPLETED", value: 5000, userId: "injetado" }
  });
  assert.equal("extra" in parsed, false);
  assert.equal("userId" in (parsed.charge ?? {}), false);

  // Campo extra assinado: aceito (assinatura confere com o corpo bruto). O mesmo corpo
  // com o campo extra alterado depois da assinatura: rejeitado, mesmo sendo descartado.
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const signed = JSON.stringify({ event: "OPENPIX:CHARGE_COMPLETED", charge: { correlationID: CORRELATION_ID, transactionID: TRANSACTION_ID, status: "COMPLETED", value: 5000, note: "a" } });
  const tampered = signed.replace('"note":"a"', '"note":"b"');
  await assert.rejects(service.handle(tampered, signPayload(signed)), (error: any) => error.statusCode === 401);
});
