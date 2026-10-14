import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { recordPaymentAudit } from "../payments/audit.service.js";
import { WooviWebhookService } from "../payments/woovi-webhook.service.js";
import {
  findBlockingManualCredits,
  lockManualCreditAccount,
  MANUAL_CREDIT_AUDIT_EVENT,
  ManualCreditBlockedError
} from "./manual-credit-guard.js";
import { ordersService } from "./orders.service.js";

// Integracao com PostgreSQL REAL (backend/.env.test): trava contra AP em dobro.
// Filtro da conta no SQL (sem take:500) e serializacao credito manual x aprovacao.

type Fixture = { userId: string; orderId: string; paymentId: string; txid: string; gameLogin: string; createdAt: Date };

async function createFixture(): Promise<Fixture> {
  const userId = randomUUID();
  const orderId = randomUUID();
  const paymentId = randomUUID();
  const txid = randomUUID().replace(/-/g, "");
  const gameLogin = `mcg${userId.slice(0, 12)}`;
  const email = `mcg-${userId}@example.com`;
  const createdAt = new Date(Date.now() - 60_000);
  await prisma.user.create({
    data: { id: userId, name: `mcg${userId.slice(0, 8)}`, email, emailNormalized: email, passwordHash: "hash", status: "active", emailVerifiedAt: new Date() }
  });
  await prisma.gameAccount.create({
    data: { userId, gameLogin, gameAccountId: String(Math.floor(Math.random() * 1_000_000_000)), status: "linked", linkedAt: new Date(), verifiedAt: new Date() }
  });
  await prisma.order.create({
    data: {
      id: orderId, userId, orderNumber: `SU-MCG-${userId.slice(0, 8).toUpperCase()}`, status: "pending_payment",
      packageCode: "royal_coin_1000", packageName: "1.000 Royal Coin", amountCents: 1000, currency: "BRL",
      rewardType: "AP", rewardAmount: 1000, metadata: { revenueSource: "ROYAL_COIN" }, createdAt
    }
  });
  await prisma.payment.create({
    data: { id: paymentId, orderId, userId, status: "pending", provider: "woovi", providerPaymentId: orderId, providerTxid: txid, amountCents: 1000, currency: "BRL" }
  });
  await prisma.order.update({ where: { id: orderId }, data: { paymentId } });
  return { userId, orderId, paymentId, txid, gameLogin, createdAt };
}

async function cleanup(fixture: Fixture, extraAuditIds: string[] = []) {
  const { userId, orderId } = fixture;
  await prisma.userRewardCycleProgressEvent.deleteMany({ where: { userId } });
  await prisma.userRewardCycle.deleteMany({ where: { userId } });
  await prisma.paymentAuditLog.deleteMany({ where: { OR: [{ userId }, { orderId }, { id: { in: extraAuditIds } }] } });
  await prisma.walletTransaction.updateMany({ where: { userId }, data: { rewardDeliveryId: null } });
  await prisma.gameDelivery.deleteMany({ where: { userId } });
  await prisma.rewardDelivery.deleteMany({ where: { userId } });
  await prisma.walletTransaction.deleteMany({ where: { userId } });
  await prisma.idempotencyKey.deleteMany({ where: { OR: [{ userId }, { key: { contains: orderId } }] } });
  await prisma.order.updateMany({ where: { userId }, data: { paymentId: null } });
  await prisma.payment.deleteMany({ where: { userId } });
  await prisma.order.deleteMany({ where: { userId } });
  await prisma.gameAccount.deleteMany({ where: { userId } });
  await prisma.user.deleteMany({ where: { id: userId } });
}

function creditAudit(accountName: string, apAmount: number) {
  return {
    actorType: "admin_future", eventType: MANUAL_CREDIT_AUDIT_EVENT, entityType: "game_account",
    success: true, metadata: { accountName, apAmount }
  };
}

test("mais de 500 creditos de outras contas nao escondem o credito do dono: aprovacao bloqueada", async (t) => {
  const fixture = await createFixture();
  const noise = Array.from({ length: 520 }, () => ({ id: randomUUID(), ...creditAudit(`outra${randomUUID().slice(0, 8)}`, 1000) }));
  t.after(() => cleanup(fixture, noise.map((row) => row.id)));
  await prisma.paymentAuditLog.createMany({ data: noise });
  // Credito do dono por ultimo (fora das 500 primeiras) e com caixa diferente.
  await new Promise((resolve) => setTimeout(resolve, 5));
  const own = await prisma.paymentAuditLog.create({ data: creditAudit(` ${fixture.gameLogin.toUpperCase()} `.trim(), 1000) });
  const processDelivery = t.mock.method(gameDeliveryService, "processDeliveryById", async () => null);

  const order = await prisma.order.findUniqueOrThrow({ where: { id: fixture.orderId } });
  assert.deepEqual(await findBlockingManualCredits(order), [own.id]);

  await assert.rejects(
    () => ordersService.approvePaymentFromVerifiedWebhook({ paymentId: fixture.paymentId, metadata: { source: "test" } }),
    (error: unknown) => error instanceof ManualCreditBlockedError && error.auditIds.includes(own.id)
  );
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: fixture.paymentId } })).status, "pending");
  assert.equal(await prisma.gameDelivery.count({ where: { orderId: fixture.orderId } }), 0);
  assert.equal(await prisma.walletTransaction.count({ where: { paymentId: fixture.paymentId } }), 0);
  assert.equal(await prisma.paymentAuditLog.count({
    where: { paymentId: fixture.paymentId, eventType: "PAYMENT_AUTO_APPROVE_BLOCKED_MANUAL_CREDIT" }
  }), 1);
  assert.equal(processDelivery.mock.callCount(), 0);

  // Reconhecimento explicito do operador libera o fluxo normal (uma unica entrega).
  const approved = await ordersService.approvePaymentFromVerifiedWebhook({
    paymentId: fixture.paymentId, metadata: { source: "test" }, acknowledgedManualCreditAuditIds: [own.id]
  });
  assert.equal(approved.alreadyApproved, false);
  assert.equal(await prisma.gameDelivery.count({ where: { orderId: fixture.orderId } }), 1);
});

test("credito manual e webhook simultaneos nunca somam AP: o webhook espera o lock e e bloqueado", async (t) => {
  const fixture = await createFixture();
  t.after(() => cleanup(fixture));
  const processDelivery = t.mock.method(gameDeliveryService, "processDeliveryById", async () => null);
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const service = new WooviWebhookService(() => publicKey.export({ type: "spki", format: "pem" }).toString());
  const payload = JSON.stringify({
    event: "OPENPIX:CHARGE_COMPLETED",
    charge: { correlationID: fixture.orderId, transactionID: fixture.txid, status: "COMPLETED", value: 1000 }
  });
  const signature = createSign("RSA-SHA256").update(payload).sign(privateKey, "base64");

  // Mesmo formato de POST /admin/game/credit-ap: lock da conta, escrita no GF
  // (lenta), auditoria de sucesso na mesma transacao.
  let releaseGfWrite!: () => void;
  const gfWrite = new Promise<void>((resolve) => { releaseGfWrite = resolve; });
  let lockHeld!: () => void;
  const lockAcquired = new Promise<void>((resolve) => { lockHeld = resolve; });
  const manualCredit = prisma.$transaction(async (tx) => {
    await lockManualCreditAccount(tx, fixture.gameLogin);
    lockHeld();
    await gfWrite;
    await recordPaymentAudit(tx, { ...creditAudit(fixture.gameLogin, 1000), requestInfo: {}, userId: fixture.userId });
  }, { timeout: 30_000 });

  await lockAcquired;
  // O webhook chega com o credito em andamento: a checagem rapida (fora da transacao)
  // ainda nao ve auditoria nenhuma; a definitiva espera o lock.
  const webhook = service.handle(payload, signature, "concurrency-test");
  await new Promise((resolve) => setTimeout(resolve, 300));
  releaseGfWrite();
  await manualCredit;
  const result = await webhook;

  assert.deepEqual(result, { accepted: true, approved: false, reason: "manual_credit_candidate_exists" });
  assert.equal(await prisma.gameDelivery.count({ where: { orderId: fixture.orderId } }), 0);
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: fixture.paymentId } })).status, "pending");
  assert.equal(processDelivery.mock.callCount(), 0);
});
