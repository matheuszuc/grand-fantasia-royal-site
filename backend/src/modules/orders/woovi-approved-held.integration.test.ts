import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import type { PixCharge } from "../payments/payment-provider.types.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import { ordersService } from "./orders.service.js";
import { autoReconcileWooviOrder } from "./woovi-auto-reconcile.js";
import { wooviPaymentReconciliationService } from "./woovi-payment-reconciliation.service.js";

// Integracao com PostgreSQL REAL (backend/.env.test): valida os CHECKs de status
// (approved_held) e o isolamento de erro por pedido no cron, que mocks nao cobrem.

type Fixture = { userId: string; orderId: string; orderNumber: string; paymentId: string; txid: string };

async function createFixture(options: { userStatus: string; createdAt?: Date }): Promise<Fixture> {
  const userId = randomUUID();
  const orderId = randomUUID();
  const paymentId = randomUUID();
  const txid = randomUUID().replace(/-/g, "");
  const email = `held-${userId}@example.com`;
  await prisma.user.create({
    data: { id: userId, name: `held${userId.slice(0, 8)}`, email, emailNormalized: email, passwordHash: "hash", status: options.userStatus, emailVerifiedAt: new Date() }
  });
  await prisma.gameAccount.create({
    data: { userId, gameLogin: `held${userId.slice(0, 12)}`, gameAccountId: String(Math.floor(Math.random() * 1_000_000_000)), status: "linked", linkedAt: new Date(), verifiedAt: new Date() }
  });
  const orderNumber = `SU-HELD-${userId.slice(0, 8).toUpperCase()}`;
  await prisma.order.create({
    data: {
      id: orderId, userId, orderNumber, status: "pending_payment", packageCode: "royal_coin_1000", packageName: "1.000 Royal Coin",
      amountCents: 1000, currency: "BRL", rewardType: "AP", rewardAmount: 1000, metadata: { revenueSource: "ROYAL_COIN" },
      ...(options.createdAt ? { createdAt: options.createdAt } : {})
    }
  });
  await prisma.payment.create({
    data: { id: paymentId, orderId, userId, status: "pending", provider: "woovi", providerPaymentId: orderId, providerTxid: txid, amountCents: 1000, currency: "BRL" }
  });
  await prisma.order.update({ where: { id: orderId }, data: { paymentId } });
  return { userId, orderId, orderNumber, paymentId, txid };
}

async function cleanup(fixture: Fixture) {
  const { userId, orderId } = fixture;
  await prisma.userRewardCycleProgressEvent.deleteMany({ where: { userId } });
  await prisma.userRewardCycle.deleteMany({ where: { userId } });
  await prisma.paymentAuditLog.deleteMany({ where: { OR: [{ userId }, { orderId }] } });
  await prisma.walletTransaction.updateMany({ where: { userId }, data: { rewardDeliveryId: null } });
  await prisma.gameDelivery.deleteMany({ where: { userId } });
  await prisma.rewardDelivery.deleteMany({ where: { userId } });
  await prisma.walletTransaction.deleteMany({ where: { userId } });
  await prisma.idempotencyKey.deleteMany({ where: { OR: [{ userId }, { key: orderId }] } });
  await prisma.order.updateMany({ where: { userId }, data: { paymentId: null } });
  await prisma.payment.deleteMany({ where: { userId } });
  await prisma.order.deleteMany({ where: { userId } });
  await prisma.gameAccount.deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
}

function mockCompletedCharges(t: TestContext, fixtures: Fixture[]) {
  t.mock.method(wooviPixService, "isEnabled", () => true);
  return t.mock.method(wooviPixService, "getPixCharge", async ({ providerPaymentId }: { providerPaymentId?: string | null }) => {
    const fixture = fixtures.find((f) => f.orderId === providerPaymentId);
    return {
      provider: "woovi", providerPaymentId: providerPaymentId!, providerTransactionId: fixture?.txid ?? null, txid: fixture?.txid ?? null,
      locationId: null, status: fixture ? "approved" : "pending", statusDetail: fixture ? "COMPLETED" : "ACTIVE",
      amountCents: 1000, currency: "BRL", externalReference: providerPaymentId!, pixCopiaECola: null, qrCodeImage: null, expiresAt: null,
      metadata: { correlationID: providerPaymentId!, transactionID: fixture?.txid ?? null, correlationIDFromProvider: true }
    } as PixCharge;
  });
}

async function financialCounts(fixture: Fixture) {
  const where = { paymentId: fixture.paymentId };
  const [wallets, rewardDeliveries, gameDeliveries, progress] = await Promise.all([
    prisma.walletTransaction.count({ where }),
    prisma.rewardDelivery.count({ where }),
    prisma.gameDelivery.count({ where: { orderId: fixture.orderId } }),
    prisma.userRewardCycleProgressEvent.count({ where })
  ]);
  return { wallets, rewardDeliveries, gameDeliveries, progress };
}

const approve = (input: Parameters<typeof ordersService.approvePaymentFromVerifiedWebhook>[0]) =>
  ordersService.approvePaymentFromVerifiedWebhook(input);

test("COMPLETED para usuario suspenso grava approved_held no Postgres, sem AP nem credito; release segue o fluxo normal e e idempotente", async (t) => {
  const fixture = await createFixture({ userStatus: "suspended" });
  t.after(() => cleanup(fixture));
  mockCompletedCharges(t, [fixture]);
  const processDelivery = t.mock.method(gameDeliveryService, "processDeliveryById", async () => null);
  const order = () => prisma.order.findUniqueOrThrow({ where: { id: fixture.orderId }, include: { payment: true } });

  const held = await autoReconcileWooviOrder(await order(), "user_status_poll", approve);
  assert.deepEqual(held, { kind: "approved", alreadyApproved: false, held: true });
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: fixture.paymentId } })).status, "approved_held");
  assert.equal((await order()).status, "approved_held");
  assert.deepEqual(await financialCounts(fixture), { wallets: 0, rewardDeliveries: 0, gameDeliveries: 0, progress: 0 });
  assert.equal(await prisma.paymentAuditLog.count({ where: { paymentId: fixture.paymentId, eventType: "PAYMENT_APPROVED_HELD" } }), 1);

  // Novo COMPLETED com o usuario ainda suspenso: continua retido, sem efeito financeiro.
  await autoReconcileWooviOrder(await order(), "woovi_reconciliation_cron", approve);
  assert.deepEqual(await financialCounts(fixture), { wallets: 0, rewardDeliveries: 0, gameDeliveries: 0, progress: 0 });

  // Liberacao em condicao valida: fluxo normal completo, uma unica vez.
  await prisma.user.update({ where: { id: fixture.userId }, data: { status: "active" } });
  const released = await ordersService.releaseHeldPayment(fixture.paymentId, { requestId: "release-1" });
  assert.equal(released.alreadyApproved, false);
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: fixture.paymentId } })).status, "approved");
  assert.equal((await order()).status, "paid");
  assert.deepEqual(await financialCounts(fixture), { wallets: 1, rewardDeliveries: 1, gameDeliveries: 1, progress: 1 });
  assert.equal(processDelivery.mock.callCount(), 1);

  // Idempotencia: release repetido e recusado; webhook/poll viram replay.
  await assert.rejects(() => ordersService.releaseHeldPayment(fixture.paymentId), /aguardando reconciliacao/);
  const replay = await approve({ paymentId: fixture.paymentId, metadata: { source: "replay" } });
  assert.equal(replay.alreadyApproved, true);
  assert.deepEqual(await financialCounts(fixture), { wallets: 1, rewardDeliveries: 1, gameDeliveries: 1, progress: 1 });
  assert.equal(processDelivery.mock.callCount(), 1);
});

test("cron no Postgres: erro inesperado no pedido A recebe backoff e o pedido B ainda e aprovado", async (t) => {
  const createdAt = new Date(Date.now() - 60 * 60 * 1000);
  t.after(() => prisma.idempotencyKey.deleteMany({ where: { scope: "job_lease", key: "woovi_payment_reconciliation" } }));
  const a = await createFixture({ userStatus: "active", createdAt });
  t.after(() => cleanup(a));
  const b = await createFixture({ userStatus: "active", createdAt: new Date(createdAt.getTime() + 60_000) });
  t.after(() => cleanup(b));
  mockCompletedCharges(t, [a, b]);
  t.mock.method(gameDeliveryService, "processDeliveryById", async () => null);
  const original = ordersService.approvePaymentFromVerifiedWebhook.bind(ordersService);
  t.mock.method(ordersService, "approvePaymentFromVerifiedWebhook", async (input: Parameters<typeof original>[0]) => {
    if (input.paymentId === a.paymentId) {
      // erro local inesperado, nao-AppError, no pedido mais antigo
      throw new TypeError("simulated local failure");
    }
    return original(input);
  });

  const summary = await wooviPaymentReconciliationService.runOnce(new Date());
  assert.ok(summary.checked >= 2, "A e B contados");
  assert.equal(summary.errors, 1);
  assert.ok(summary.approved >= 1);

  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: a.paymentId } })).status, "pending");
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: b.paymentId } })).status, "approved");
  assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: b.orderId } })).status, "paid");

  const stateA = await prisma.idempotencyKey.findUniqueOrThrow({ where: { scope_key: { scope: "woovi_payment_reconcile", key: a.orderId } } });
  const body = stateA.responseBody as { attempts: number; lastResult: string; nextAttemptAt: string };
  assert.equal(body.attempts, 1);
  assert.equal(body.lastResult, "error:unexpected");
  assert.ok(new Date(body.nextAttemptAt).getTime() > Date.now());
  assert.doesNotMatch(JSON.stringify(stateA.responseBody), /simulated local failure/, "mensagem bruta nao e persistida");
});

test("cron no Postgres concilia pedido recente mesmo quando o lote antigo esta em backoff", async (t) => {
  const batchSize = env.WOOVI_PAYMENT_RECONCILE_BATCH_SIZE;
  env.WOOVI_PAYMENT_RECONCILE_BATCH_SIZE = 1;
  t.after(() => { env.WOOVI_PAYMENT_RECONCILE_BATCH_SIZE = batchSize; });
  t.after(() => prisma.idempotencyKey.deleteMany({ where: { scope: "job_lease", key: "woovi_payment_reconciliation" } }));

  const now = new Date();
  const oldest = now.getTime() - 13 * 24 * 60 * 60 * 1000;
  const deferred: Fixture[] = [];
  for (let index = 0; index < 5; index += 1) {
    const fixture = await createFixture({ userStatus: "active", createdAt: new Date(oldest + index * 60_000) });
    deferred.push(fixture);
    t.after(() => cleanup(fixture));
  }
  const due = await createFixture({ userStatus: "active", createdAt: new Date(oldest + 5 * 60_000) });
  t.after(() => cleanup(due));
  const nextAttemptAt = new Date(now.getTime() + 60_000).toISOString();
  await prisma.idempotencyKey.createMany({
    data: deferred.map(({ orderId }) => ({
      scope: "woovi_payment_reconcile", key: orderId, status: "processing",
      expiresAt: new Date(nextAttemptAt), responseBody: { attempts: 1, nextAttemptAt, lastResult: "pending" }
    }))
  });
  const woovi = mockCompletedCharges(t, [due]);
  t.mock.method(gameDeliveryService, "processDeliveryById", async () => null);

  const summary = await wooviPaymentReconciliationService.runOnce(now);

  assert.equal(summary.checked, 1);
  assert.equal(summary.approved, 1);
  assert.equal(woovi.mock.calls[0]?.arguments[0].providerPaymentId, due.orderId);
  assert.equal((await prisma.order.findUniqueOrThrow({ where: { id: due.orderId } })).status, "paid");
});
