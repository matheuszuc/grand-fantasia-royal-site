import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { userRewardCycleService } from "../rewards/reward-cycle.service.js";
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

// Com `sameAccount`, cria um segundo pedido para o mesmo usuario/conta GF.
async function createFixture(sameAccount?: Fixture): Promise<Fixture> {
  const userId = sameAccount?.userId ?? randomUUID();
  const orderId = randomUUID();
  const paymentId = randomUUID();
  const txid = randomUUID().replace(/-/g, "");
  const gameLogin = sameAccount?.gameLogin ?? `mcg${userId.slice(0, 12)}`;
  const email = `mcg-${userId}@example.com`;
  const createdAt = new Date(Date.now() - 60_000);
  if (!sameAccount) {
    await prisma.user.create({
      data: { id: userId, name: `mcg${userId.slice(0, 8)}`, email, emailNormalized: email, passwordHash: "hash", status: "active", emailVerifiedAt: new Date() }
    });
    await prisma.gameAccount.create({
      data: { userId, gameLogin, gameAccountId: String(Math.floor(Math.random() * 1_000_000_000)), status: "linked", linkedAt: new Date(), verifiedAt: new Date() }
    });
  }
  await prisma.order.create({
    data: {
      id: orderId, userId, orderNumber: `SU-MCG-${orderId.slice(0, 8).toUpperCase()}`, status: "pending_payment",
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

// Teto curto: um deadlock (ou espera sem fim) falha o teste em vez de travar a suite.
function withTimeout<T>(promise: Promise<T>, label: string, ms = 10_000): Promise<T> {
  let timer: NodeJS.Timeout | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new Error(`timeout (${ms}ms): ${label}`)), ms); })
  ]).finally(() => clearTimeout(timer));
}

// Espera ate alguma sessao ficar bloqueada num advisory lock; devolve o pid dela.
async function waitForAdvisoryWaiter() {
  for (let attempt = 0; attempt < 250; attempt += 1) {
    const rows = await prisma.$queryRaw<Array<{ pid: number }>>`
      SELECT pid FROM pg_locks WHERE locktype = 'advisory' AND NOT granted`;
    if (rows[0]) return rows[0].pid;
    await new Promise((resolve) => setTimeout(resolve, 20));
  }
  throw new Error("nenhuma sessao esperando advisory lock");
}

// POST /admin/game/credit-ap real (API key mockada, idempotencia e auditoria no Postgres).
async function creditApClient(t: TestContext, actorUserId: string) {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  const key = { id: randomUUID(), userId: actorUserId, scopes: ["game_delivery"], user: { id: actorUserId, role: "ADMIN", status: "active" } };
  t.mock.method(adminApiKeyService, "findActiveBySecret", async () => key as never);
  t.mock.method(adminApiKeyService, "touchLastUsed", async () => key as never);
  t.mock.method(gfDatabaseService, "accountExists", async () => true);
  t.after(async () => {
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
  });
  return (accountName: string, idempotencyKey: string) => app.inject({
    method: "POST", url: "/admin/game/credit-ap",
    headers: { "content-type": "application/json", "x-admin-api-key": "suk_test", "idempotency-key": idempotencyKey },
    payload: { accountName, apAmount: 1000, confirmationCode: "CONFIRMAR" }
  });
}

test("ordem inversa: aprovacao segurando o lock da conta faz o credit-ap esperar, sem deadlock", async (t) => {
  const fixture = await createFixture();
  const idempotencyKey = `mcg-${randomUUID()}`;
  t.after(async () => {
    await prisma.paymentAuditLog.deleteMany({ where: { idempotencyKey } });
    await cleanup(fixture);
  });
  t.mock.method(gameDeliveryService, "processDeliveryById", async () => null);
  const events: string[] = [];
  const creditAp = t.mock.method(gfDatabaseService, "creditAp", async () => { events.push("gf_write"); });
  const postCredit = await creditApClient(t, fixture.userId);

  // Pausa a aprovacao REAL dentro da transacao, ja com FOR UPDATE e o lock da conta.
  let releaseApproval!: () => void;
  const approvalGate = new Promise<void>((resolve) => { releaseApproval = resolve; });
  let insideApproval!: () => void;
  const approvalHoldsLock = new Promise<void>((resolve) => { insideApproval = resolve; });
  const original = userRewardCycleService.addProgressFromPaymentTx.bind(userRewardCycleService);
  t.mock.method(userRewardCycleService, "addProgressFromPaymentTx", async (...args: Parameters<typeof original>) => {
    insideApproval();
    await approvalGate;
    return original(...args);
  });

  const approval = ordersService.approvePaymentFromVerifiedWebhook({ paymentId: fixture.paymentId, metadata: { source: "test" } })
    .then((result) => { events.push("approval_committed"); return result; });
  await withTimeout(approvalHoldsLock, "aprovacao chegar ao lock");

  const credit = postCredit(fixture.gameLogin, idempotencyKey);
  await withTimeout(waitForAdvisoryWaiter(), "credit-ap esperar o lock");
  assert.equal(creditAp.mock.callCount(), 0, "credit-ap nao escreve no GF enquanto a aprovacao segura o lock");

  releaseApproval();
  const approved = await withTimeout(approval, "aprovacao concluir");
  const response = await withTimeout(credit, "credit-ap concluir");

  assert.equal(approved.alreadyApproved, false);
  assert.equal(response.statusCode, 200, response.body);
  assert.deepEqual(events, ["approval_committed", "gf_write"]);
  assert.equal(await prisma.gameDelivery.count({ where: { orderId: fixture.orderId } }), 1);
});

test("credit-ap que falha ainda esperando o lock termina em falha limpa, nao unknown_external_outcome", async (t) => {
  const fixture = await createFixture();
  const idempotencyKey = `mcg-${randomUUID()}`;
  t.after(async () => {
    await prisma.paymentAuditLog.deleteMany({ where: { idempotencyKey } });
    await cleanup(fixture);
  });
  const creditAp = t.mock.method(gfDatabaseService, "creditAp", async () => undefined);
  const postCredit = await creditApClient(t, fixture.userId);

  let releaseHolder!: () => void;
  const holderGate = new Promise<void>((resolve) => { releaseHolder = resolve; });
  let holding!: () => void;
  const holderHasLock = new Promise<void>((resolve) => { holding = resolve; });
  const holder = prisma.$transaction(async (tx) => {
    await lockManualCreditAccount(tx, fixture.gameLogin);
    holding();
    await holderGate;
  }, { timeout: 30_000 });
  await withTimeout(holderHasLock, "segurar o lock");

  const credit = postCredit(fixture.gameLogin, idempotencyKey);
  const waiterPid = await withTimeout(waitForAdvisoryWaiter(), "credit-ap esperar o lock");
  // Falha enquanto espera: cancela a consulta do lock no Postgres.
  await prisma.$queryRaw`SELECT pg_cancel_backend(${waiterPid}::int)`;
  const failed = await withTimeout(credit, "credit-ap falhar");
  releaseHolder();
  await holder;

  assert.ok(failed.statusCode >= 500, `esperado erro, veio ${failed.statusCode}`);
  assert.equal(creditAp.mock.callCount(), 0, "nada foi escrito no GF");
  assert.equal(await prisma.idempotencyKey.count({ where: { key: idempotencyKey } }), 0, "reserva liberada");
  assert.equal(await prisma.idempotencyKey.count({
    where: { userId: fixture.userId, status: "unknown_external_outcome" }
  }), 0);
  const audits = await prisma.paymentAuditLog.findMany({ where: { idempotencyKey, eventType: MANUAL_CREDIT_AUDIT_EVENT } });
  assert.deepEqual(audits.map((audit) => audit.success), [false]);

  // Falha limpa: a mesma chave pode ser reusada e o credito sai uma unica vez.
  const retried = await withTimeout(postCredit(fixture.gameLogin, idempotencyKey), "nova tentativa");
  assert.equal(retried.statusCode, 200, retried.body);
  assert.equal(creditAp.mock.callCount(), 1);
});

test("duas aprovacoes simultaneas de pedidos diferentes da mesma conta concluem sem deadlock e sem entrega duplicada", async (t) => {
  const first = await createFixture();
  const second = await createFixture(first);
  t.after(() => cleanup(first));
  t.mock.method(gameDeliveryService, "processDeliveryById", async () => null);

  // Segura cada aprovacao dentro da transacao ate a outra tambem estar em andamento,
  // para que as duas disputem o lock da conta segurando o FOR UPDATE do proprio pedido.
  let arrived = 0;
  let releaseBoth!: () => void;
  const bothInside = new Promise<void>((resolve) => { releaseBoth = resolve; });
  const original = userRewardCycleService.addProgressFromPaymentTx.bind(userRewardCycleService);
  t.mock.method(userRewardCycleService, "addProgressFromPaymentTx", async (...args: Parameters<typeof original>) => {
    arrived += 1;
    if (arrived === 2) releaseBoth();
    await Promise.race([bothInside, new Promise((resolve) => setTimeout(resolve, 500))]);
    return original(...args);
  });

  const approve = (paymentId: string) => ordersService.approvePaymentFromVerifiedWebhook({ paymentId, metadata: { source: "test" } });
  const results = await withTimeout(Promise.all([
    approve(first.paymentId),
    approve(second.paymentId),
    // Replay concorrente do primeiro pedido: nao pode gerar segunda entrega.
    approve(first.paymentId)
  ]), "aprovacoes simultaneas");

  assert.equal(results.filter((result) => !result.alreadyApproved).length, 2);
  for (const fixture of [first, second]) {
    assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: fixture.paymentId } })).status, "approved");
    assert.equal(await prisma.gameDelivery.count({ where: { orderId: fixture.orderId } }), 1);
    assert.equal(await prisma.walletTransaction.count({ where: { paymentId: fixture.paymentId } }), 1);
  }
});
