import assert from "node:assert/strict";
import { createSign, generateKeyPairSync } from "node:crypto";
import test, { type TestContext } from "node:test";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { ordersService } from "../orders/orders.service.js";
import { getWebhookStats, resetWebhookStatsForTests } from "./woovi-webhook-telemetry.js";
import { WooviWebhookService } from "./woovi-webhook.service.js";

const { privateKey, publicKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
const PUBLIC_KEY_PEM = publicKey.export({ type: "spki", format: "pem" }).toString();
const ORDER_ID = "d5907404-1e72-47ca-8ba2-a9a5ecf811ec";
const PAYMENT_ID = "22222222-2222-4222-8222-222222222222";
const USER_ID = "33333333-3333-4333-8333-333333333333";
const TX_ID = "78c6087dc9a049f89a86bae60a3d7aaa";

function sign(raw: string) {
  const signer = createSign("RSA-SHA256");
  signer.update(raw, "utf8");
  signer.end();
  return signer.sign(privateKey, "base64");
}

function payload(value = 1000) {
  return JSON.stringify({ event: "OPENPIX:CHARGE_COMPLETED", charge: { correlationID: ORDER_ID, transactionID: TX_ID, status: "COMPLETED", value } });
}

function stub(t: TestContext, target: object, name: string, impl: (...args: any[]) => unknown) {
  const record = target as Record<string, unknown>;
  const original = Object.getOwnPropertyDescriptor(record, name);
  const fn = t.mock.fn(impl);
  Object.defineProperty(record, name, { value: fn, configurable: true, writable: true });
  t.after(() => (original ? Object.defineProperty(record, name, original) : delete record[name]));
  return fn;
}

function wire(t: TestContext, options: { manualCredit?: boolean; payment?: boolean } = {}) {
  resetWebhookStatsForTests();
  const idem = new Set<string>();
  stub(t, prisma.idempotencyKey, "create", async ({ data }: { data: { key: string } }) => {
    if (idem.has(data.key)) throw { code: "P2002" };
    idem.add(data.key);
    return data;
  });
  stub(t, prisma.idempotencyKey, "update", async () => ({}));
  stub(t, prisma.idempotencyKey, "updateMany", async () => ({ count: 0 }));
  stub(t, prisma.idempotencyKey, "findMany", async () => []);
  stub(t, prisma.payment, "findFirst", async () => options.payment === false ? null : ({
    id: PAYMENT_ID, orderId: ORDER_ID, userId: USER_ID, provider: "woovi", providerTxid: null, amountCents: 1000, currency: "BRL"
  }));
  stub(t, prisma.payment, "update", async () => ({}));
  stub(t, prisma.order, "findUnique", async () => ({ id: ORDER_ID, userId: USER_ID, createdAt: new Date("2026-09-25T20:00:00Z"), rewardAmount: 1000, rewardType: "ROYAL_COIN" }));
  stub(t, prisma.gameAccount, "findFirst", async () => ({ gameLogin: "haya" }));
  // Consulta SQL da trava de credito manual (conta filtrada no banco).
  stub(t, prisma, "$queryRaw", async () => options.manualCredit
    ? [{ id: "00000000-0000-4000-8000-00000000d001", metadata: { accountName: "haya", apAmount: 1000 }, createdAt: new Date("2026-09-25T23:53:40Z") }]
    : []);
  const audits = stub(t, prisma.paymentAuditLog, "create", async ({ data }: { data: unknown }) => data);
  const approve = t.mock.method(ordersService, "approvePaymentFromVerifiedWebhook", async () => ({ alreadyApproved: false }));
  return { approve, audits };
}

test("webhook COMPLETED com credito manual de AP compativel NAO aprova (haya/drugdrug)", async (t) => {
  const { approve, audits } = wire(t, { manualCredit: true });
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const raw = payload();
  const result = await service.handle(raw, sign(raw), "req-1");
  assert.deepEqual(result, { accepted: true, approved: false, reason: "manual_credit_candidate_exists" });
  assert.equal(approve.mock.callCount(), 0);
  const audit = audits.mock.calls[0]!.arguments[0]!.data as Record<string, any>;
  assert.equal(audit.eventType, "PAYMENT_AUTO_APPROVE_BLOCKED_MANUAL_CREDIT");
  assert.equal(getWebhookStats().counts.manual_credit_blocked, 1);
});

test("telemetria distingue processado, duplicado, assinatura invalida e pedido inexistente", async (t) => {
  const { approve } = wire(t);
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const raw = payload();

  await service.handle(raw, sign(raw), "req-1");
  await service.handle(raw, sign(raw), "req-2");
  await assert.rejects(() => service.handle(raw, "assinatura-falsa", "req-3"), (error: unknown) => error instanceof AppError && error.statusCode === 401);
  await assert.rejects(() => service.handle(raw, undefined, "req-4"), (error: unknown) => error instanceof AppError && error.statusCode === 401);
  await assert.rejects(() => service.handle("{", undefined, "req-5"), (error: unknown) => error instanceof AppError && error.statusCode === 400);

  const stats = getWebhookStats();
  assert.equal(stats.received, 5);
  assert.equal(stats.counts.processed, 1);
  assert.equal(stats.counts.duplicate, 1);
  assert.equal(stats.counts.invalid_signature, 2, "sem assinatura continua rejeitado");
  assert.equal(stats.counts.invalid_payload, 1);
  assert.ok(stats.lastProcessedAt);
  assert.equal(approve.mock.callCount(), 1);
  assert.doesNotMatch(JSON.stringify(stats), /assinatura-falsa|BEGIN PUBLIC KEY/);
});

test("telemetria registra payment_not_found e amount_mismatch", async (t) => {
  wire(t, { payment: false });
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const raw = payload();
  assert.equal(((await service.handle(raw, sign(raw))) as { reason?: string }).reason, "payment_not_found");
  assert.equal(getWebhookStats().counts.payment_not_found, 1);
});

test("telemetria registra amount_mismatch sem aprovar", async (t) => {
  const { approve } = wire(t);
  const service = new WooviWebhookService(() => PUBLIC_KEY_PEM);
  const raw = payload(999);
  assert.equal(((await service.handle(raw, sign(raw))) as { reason?: string }).reason, "amount_mismatch");
  assert.equal(getWebhookStats().counts.amount_mismatch, 1);
  assert.equal(approve.mock.callCount(), 0);
});
