import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { mock } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { findBlockingManualCredits } from "../orders/manual-credit-guard.js";
import { manualRewardPurchaseService } from "./manual-reward-purchase.service.js";

const actorId = randomUUID();
const requestInfo = { requestId: randomUUID(), ip: "127.0.0.1", userAgent: "manual-purchase-test" };

async function createPlayer() {
  const suffix = randomUUID().replaceAll("-", "").slice(0, 12);
  const user = await prisma.user.create({
    data: {
      name: `player${suffix}`,
      email: `manual-${suffix}@example.test`,
      emailNormalized: `manual-${suffix}@example.test`,
      passwordHash: "test-only",
      role: "USER",
      status: "active",
      emailVerifiedAt: new Date()
    }
  });
  const gameLogin = `manual${suffix}`;
  await prisma.gameAccount.create({ data: { userId: user.id, gameLogin, status: "linked" } });
  return { user, gameLogin };
}

async function cleanup(userIds: string[]) {
  await prisma.paymentAuditLog.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.manualRechargeAudit.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.gameDelivery.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRewardCycleProgressEvent.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.rewardDelivery.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.walletTransaction.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.userRewardCycle.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.gameAccount.deleteMany({ where: { userId: { in: userIds } } });
  await prisma.user.deleteMany({ where: { id: { in: userIds } } });
}

test("compra externa: 20 chamadas concorrentes geram um credito, um evento e uma entrega", async () => {
  const { user, gameLogin } = await createPlayer();
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const credit = mock.method(gfDatabaseService, "creditApWithBalanceSnapshot", async ({ apAmount }: { apAmount: number }) => ({ rcBefore: 2500, rcAdded: apAmount, rcAfter: 2500 + apAmount }));
  const reference = `PAYPAL-${randomUUID()}`;
  try {
    const results = await Promise.all(Array.from({ length: 20 }, () => manualRewardPurchaseService.create({
      userId: user.id, amount: 40_000, externalReference: reference.toLowerCase(),
      confirmationText: gameLogin, actorId, requestInfo
    })));
    assert.equal(results.filter((row) => !row.replay).length, 1);
    assert.equal(results.filter((row) => row.replay).length, 19);
    assert.equal(credit.mock.callCount(), 1);
    assert.equal(await prisma.walletTransaction.count({ where: { userId: user.id } }), 1);
    assert.equal(await prisma.rewardDelivery.count({ where: { userId: user.id } }), 1);
    assert.equal(await prisma.gameDelivery.count({ where: { userId: user.id, type: "CREDIT_AP", apAmount: 40_000 } }), 1);
    assert.equal(await prisma.userRewardCycleProgressEvent.count({ where: { userId: user.id, sourceType: "manual_external_purchase" } }), 1);
    const receipt = await prisma.manualRechargeAudit.findFirstOrThrow({ where: { userId: user.id } });
    assert.equal(receipt.status, "delivered");
    assert.equal(receipt.rcBefore, 2500);
    assert.equal(receipt.rcAdded, 40_000);
    assert.equal(receipt.rcAfter, 42_500);
    assert.equal(receipt.rcAfter, receipt.rcBefore! + receipt.rcAdded);
    assert.equal(receipt.performedBy, "Royal Team");
    assert.equal(await prisma.manualRechargeAudit.count({ where: { userId: user.id } }), 1);
    assert.equal((await prisma.userRewardCycle.findFirstOrThrow({ where: { userId: user.id, status: "active" } })).accumulatedUp, 40_000);
    assert.equal(await prisma.userRewardTierClaim.count({ where: { userId: user.id } }), 0);
    const audit = await prisma.paymentAuditLog.findFirstOrThrow({ where: { userId: user.id, eventType: "ADMIN_MANUAL_REWARD_PURCHASE" } });
    assert.equal(audit.actorId, actorId);

    const replay = await manualRewardPurchaseService.create({
      userId: user.id, amount: 40_000, externalReference: reference,
      confirmationText: gameLogin, actorId, requestInfo
    });
    assert.equal(replay.replay, true);
    await assert.rejects(manualRewardPurchaseService.create({
      userId: user.id, amount: 80_000, externalReference: reference,
      confirmationText: gameLogin, actorId, requestInfo
    }), (error: { statusCode?: number }) => error.statusCode === 409);
  } finally {
    credit.mock.restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
    await cleanup([user.id]);
  }
});

test("referencias distintas somam sem limitar a Escala ao ultimo rank; referencia nao pode mudar de usuario", async () => {
  const first = await createPlayer();
  const second = await createPlayer();
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const credit = mock.method(gfDatabaseService, "creditApWithBalanceSnapshot", async ({ apAmount }: { apAmount: number }) => ({ rcBefore: 0, rcAdded: apAmount, rcAfter: apAmount }));
  const reference = `EXT-${randomUUID()}`;
  try {
    for (const [index, amount] of [40_000, 80_000].entries()) {
      await manualRewardPurchaseService.create({
        userId: first.user.id, amount, externalReference: `${reference}-${index}`,
        confirmationText: first.gameLogin, actorId, requestInfo
      });
    }
    assert.equal((await prisma.userRewardCycle.findFirstOrThrow({ where: { userId: first.user.id, status: "active" } })).accumulatedUp, 120_000);
    assert.equal(await prisma.walletTransaction.count({ where: { userId: first.user.id } }), 2);
    assert.deepEqual(credit.mock.calls.map((call) => call.arguments[0]?.apAmount), [40_000, 80_000]);
    const replay = await manualRewardPurchaseService.create({
      userId: first.user.id, amount: 40_000, externalReference: `${reference}-0`,
      confirmationText: first.gameLogin, actorId, requestInfo
    });
    assert.equal(replay.replay, true);
    assert.equal(replay.previousAccumulatedUp, 0);
    assert.equal(replay.newAccumulatedUp, 40_000);
    assert.deepEqual(await findBlockingManualCredits({
      id: randomUUID(), userId: first.user.id, rewardAmount: 40_000,
      rewardType: "AP", createdAt: new Date(0)
    }), []);
    await assert.rejects(manualRewardPurchaseService.create({
      userId: second.user.id, amount: 40_000, externalReference: `${reference}-0`,
      confirmationText: second.gameLogin, actorId, requestInfo
    }), (error: { statusCode?: number }) => error.statusCode === 409);
  } finally {
    credit.mock.restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
    await cleanup([first.user.id, second.user.id]);
  }
});

test("busca exata por email e login; contas bloqueadas, sem vinculo e inexistentes", async () => {
  const player = await createPlayer();
  try {
    const byEmail = await manualRewardPurchaseService.findUser(player.user.email.toUpperCase());
    const byLogin = await manualRewardPurchaseService.findUser(player.gameLogin);
    assert.equal(byEmail.userId, player.user.id);
    assert.equal(byLogin.userId, player.user.id);
    await assert.rejects(manualRewardPurchaseService.findUser("missing-player"), (error: { statusCode?: number }) => error.statusCode === 404);
    await prisma.user.update({ where: { id: player.user.id }, data: { status: "suspended" } });
    await assert.rejects(manualRewardPurchaseService.create({
      userId: player.user.id, amount: 40_000, externalReference: `SUSPENDED-${randomUUID()}`,
      confirmationText: player.gameLogin, actorId, requestInfo
    }), (error: { statusCode?: number }) => error.statusCode === 409);
    await prisma.user.update({ where: { id: player.user.id }, data: { status: "deleted" } });
    await assert.rejects(manualRewardPurchaseService.create({
      userId: player.user.id, amount: 40_000, externalReference: `DELETED-${randomUUID()}`,
      confirmationText: player.gameLogin, actorId, requestInfo
    }), (error: { statusCode?: number }) => error.statusCode === 409);
    await prisma.user.update({ where: { id: player.user.id }, data: { status: "active" } });
    await assert.rejects(manualRewardPurchaseService.create({
      userId: player.user.id, amount: 40_000, externalReference: `WRONGLOGIN-${randomUUID()}`,
      confirmationText: "wronglogin", actorId, requestInfo
    }), (error: { statusCode?: number }) => error.statusCode === 400);
    if (env.EMAIL_REQUIRE_VERIFIED) {
      await prisma.user.update({ where: { id: player.user.id }, data: { emailVerifiedAt: null } });
      await assert.rejects(manualRewardPurchaseService.create({
        userId: player.user.id, amount: 40_000, externalReference: `UNVERIFIED-${randomUUID()}`,
        confirmationText: player.gameLogin, actorId, requestInfo
      }), (error: { statusCode?: number }) => error.statusCode === 409);
      await prisma.user.update({ where: { id: player.user.id }, data: { emailVerifiedAt: new Date() } });
    }
    await prisma.gameAccount.deleteMany({ where: { userId: player.user.id } });
    await assert.rejects(manualRewardPurchaseService.create({
      userId: player.user.id, amount: 40_000, externalReference: `NOLINK-${randomUUID()}`,
      confirmationText: player.gameLogin, actorId, requestInfo
    }), (error: { statusCode?: number }) => error.statusCode === 409);
  } finally {
    await cleanup([player.user.id]);
  }
});

test("timeout depois do despacho ao GF conserva compra e marca resultado desconhecido", async () => {
  const player = await createPlayer();
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const credit = mock.method(gfDatabaseService, "creditApWithBalanceSnapshot", async () => { throw new Error("timeout de teste"); });
  try {
    const input = { userId: player.user.id, amount: 40_000, externalReference: `TIMEOUT-${randomUUID()}`,
      confirmationText: player.gameLogin, actorId, requestInfo };
    const first = await manualRewardPurchaseService.create(input);
    const replay = await manualRewardPurchaseService.create(input);
    assert.equal(first.deliveryStatus, "unknown_external_outcome");
    const receipt = await prisma.manualRechargeAudit.findFirstOrThrow({ where: { userId: player.user.id } });
    assert.equal(receipt.status, "unknown_external_outcome");
    assert.equal(receipt.rcBefore, null);
    assert.equal(receipt.rcAfter, null);
    assert.equal(replay.deliveryStatus, "unknown_external_outcome");
    assert.equal(credit.mock.callCount(), 1);
    assert.equal(await prisma.walletTransaction.count({ where: { userId: player.user.id } }), 1);
    assert.equal((await prisma.userRewardCycle.findFirstOrThrow({ where: { userId: player.user.id, status: "active" } })).accumulatedUp, 40_000);
  } finally {
    credit.mock.restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
    await cleanup([player.user.id]);
  }
});

test("falha na criacao da GameDelivery desfaz wallet, entrega e progresso", async () => {
  const player = await createPlayer();
  const creation = mock.method(gameDeliveryService, "createManualPurchaseCreditTx", async () => { throw new Error("test rollback"); });
  try {
    await assert.rejects(manualRewardPurchaseService.create({
      userId: player.user.id, amount: 40_000, externalReference: `ROLLBACK-${randomUUID()}`,
      confirmationText: player.gameLogin, actorId, requestInfo
    }));
    assert.equal(await prisma.walletTransaction.count({ where: { userId: player.user.id } }), 0);
    assert.equal(await prisma.rewardDelivery.count({ where: { userId: player.user.id } }), 0);
    assert.equal(await prisma.userRewardCycleProgressEvent.count({ where: { userId: player.user.id } }), 0);
    assert.equal(await prisma.userRewardCycle.count({ where: { userId: player.user.id } }), 0);
    assert.equal(await prisma.manualRechargeAudit.count({ where: { userId: player.user.id } }), 0);
  } finally {
    creation.mock.restore();
    await cleanup([player.user.id]);
  }
});

async function withDelivery(run: (credit: { mock: { callCount(): number } }) => Promise<void>, rcBefore = 10_000) {
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const credit = mock.method(gfDatabaseService, "creditApWithBalanceSnapshot", async ({ apAmount }: { apAmount: number }) => ({
    rcBefore, rcAdded: apAmount, rcAfter: rcBefore + apAmount
  }));
  try {
    await run(credit);
  } finally {
    credit.mock.restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
  }
}

async function countOperationRows(userId: string) {
  return {
    wallet: await prisma.walletTransaction.count({ where: { userId } }),
    reward: await prisma.rewardDelivery.count({ where: { userId } }),
    game: await prisma.gameDelivery.count({ where: { userId, type: "CREDIT_AP" } }),
    receipt: await prisma.manualRechargeAudit.count({ where: { userId } }),
    progress: await prisma.userRewardCycleProgressEvent.count({ where: { userId, sourceType: "manual_external_purchase" } })
  };
}

const operationConflict = (error: { statusCode?: number; code?: string }) =>
  error.statusCode === 409 && error.code === "MANUAL_PURCHASE_OPERATION_CONFLICT";

test("operationId: referencia livre repetida gera operacoes independentes; replay e dados divergentes", async () => {
  const player = await createPlayer();
  const other = await createPlayer();
  try {
    await withDelivery(async (credit) => {
      const operationA = randomUUID();
      const base = { userId: player.user.id, confirmationText: player.gameLogin, actorId, requestInfo };
      const first = await manualRewardPurchaseService.create({ ...base, amount: 5_000, externalReference: "  Life Wise ", operationId: operationA });
      assert.equal(first.replay, false);
      assert.equal(first.deliveryStatus, "delivered");
      assert.equal(first.externalReference, "Life Wise");

      // Retry apos resposta perdida: mesmo operationId (case-insensitive) => replay.
      for (const id of [operationA, operationA.toUpperCase(), operationA]) {
        const replay = await manualRewardPurchaseService.create({ ...base, amount: 5_000, externalReference: "Life Wise", operationId: id });
        assert.equal(replay.replay, true);
        assert.equal(replay.walletTransactionId, first.walletTransactionId);
      }
      assert.deepEqual(await countOperationRows(player.user.id), { wallet: 1, reward: 1, game: 1, receipt: 1, progress: 1 });
      assert.equal(credit.mock.callCount(), 1);

      // Mesmo operationId com amount, referencia ou usuario diferentes => 409.
      await assert.rejects(manualRewardPurchaseService.create({ ...base, amount: 10_000, externalReference: "Life Wise", operationId: operationA }), operationConflict);
      await assert.rejects(manualRewardPurchaseService.create({ ...base, amount: 5_000, externalReference: "Life (Wise)", operationId: operationA }), operationConflict);
      await assert.rejects(manualRewardPurchaseService.create({ ...base, amount: 5_000, externalReference: "life wise", operationId: operationA }), operationConflict);
      await assert.rejects(manualRewardPurchaseService.create({
        ...base, userId: other.user.id, confirmationText: other.gameLogin, amount: 5_000, externalReference: "Life Wise", operationId: operationA
      }), operationConflict);
      assert.equal(await prisma.walletTransaction.count({ where: { userId: other.user.id } }), 0);

      // Nova operacao com a MESMA referencia => segunda compra valida.
      const second = await manualRewardPurchaseService.create({ ...base, amount: 3_000, externalReference: "Life Wise", operationId: randomUUID() });
      assert.equal(second.replay, false);
      assert.notEqual(second.walletTransactionId, first.walletTransactionId);
      assert.deepEqual(await countOperationRows(player.user.id), { wallet: 2, reward: 2, game: 2, receipt: 2, progress: 2 });
      assert.equal(credit.mock.callCount(), 2);
      assert.equal((await prisma.userRewardCycle.findFirstOrThrow({ where: { userId: player.user.id, status: "active" } })).accumulatedUp, 8_000);
      const receipts = await prisma.manualRechargeAudit.findMany({ where: { userId: player.user.id }, orderBy: { rcAdded: "desc" } });
      assert.deepEqual(receipts.map((row) => [row.externalReference, row.status, row.rcAdded]), [["Life Wise", "delivered", 5_000], ["Life Wise", "delivered", 3_000]]);
      for (const row of receipts) {
        assert.equal(row.rcAfter, row.rcBefore! + row.rcAdded);
        assert.notEqual(row.deliveredAt, null);
      }
      const wallets = await prisma.walletTransaction.findMany({ where: { userId: player.user.id } });
      assert.deepEqual(wallets.map((row) => row.sourceId), ["Life Wise", "Life Wise"]);
      // confirmationCode nunca e persistido.
      const audits = await prisma.paymentAuditLog.findMany({ where: { userId: player.user.id } });
      assert.doesNotMatch(JSON.stringify(audits), /confirmationCode/);
    });
  } finally {
    await cleanup([player.user.id, other.user.id]);
  }
});

test("operationId: 20 requests concorrentes da mesma operacao creditam uma vez", async () => {
  const player = await createPlayer();
  try {
    await withDelivery(async (credit) => {
      const operationId = randomUUID();
      const results = await Promise.all(Array.from({ length: 20 }, () => manualRewardPurchaseService.create({
        userId: player.user.id, amount: 5_000, externalReference: "Life Wise", operationId,
        confirmationText: player.gameLogin, actorId, requestInfo
      })));
      assert.equal(results.filter((row) => !row.replay).length, 1);
      assert.equal(credit.mock.callCount(), 1);
      assert.deepEqual(await countOperationRows(player.user.id), { wallet: 1, reward: 1, game: 1, receipt: 1, progress: 1 });
    });
  } finally {
    await cleanup([player.user.id]);
  }
});

test("operationId: operacoes concorrentes com a mesma referencia sao independentes", async () => {
  const player = await createPlayer();
  try {
    await withDelivery(async (credit) => {
      const operations: Array<[string, number]> = [[randomUUID(), 5_000], [randomUUID(), 3_000]];
      const results = await Promise.all(operations.flatMap(([operationId, amount]) => Array.from({ length: 5 }, () => manualRewardPurchaseService.create({
        userId: player.user.id, amount, externalReference: "Life Wise", operationId,
        confirmationText: player.gameLogin, actorId, requestInfo
      }))));
      assert.equal(results.filter((row) => !row.replay).length, 2);
      assert.equal(credit.mock.callCount(), 2);
      assert.deepEqual(await countOperationRows(player.user.id), { wallet: 2, reward: 2, game: 2, receipt: 2, progress: 2 });
      assert.equal((await prisma.userRewardCycle.findFirstOrThrow({ where: { userId: player.user.id, status: "active" } })).accumulatedUp, 8_000);
    });
  } finally {
    await cleanup([player.user.id]);
  }
});

test("operationId: unknown_external_outcome nao e repetido no retry da mesma operacao", async () => {
  const player = await createPlayer();
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const credit = mock.method(gfDatabaseService, "creditApWithBalanceSnapshot", async () => { throw new Error("timeout de teste"); });
  try {
    const input = { userId: player.user.id, amount: 5_000, externalReference: "Pagamento do José - Wise (2)",
      operationId: randomUUID(), confirmationText: player.gameLogin, actorId, requestInfo };
    const first = await manualRewardPurchaseService.create(input);
    const retry = await manualRewardPurchaseService.create(input);
    assert.equal(first.deliveryStatus, "unknown_external_outcome");
    assert.equal(retry.replay, true);
    assert.equal(retry.deliveryStatus, "unknown_external_outcome");
    assert.equal(credit.mock.callCount(), 1);
    const receipt = await prisma.manualRechargeAudit.findFirstOrThrow({ where: { userId: player.user.id } });
    assert.equal(receipt.status, "unknown_external_outcome");
    assert.equal(receipt.externalReference, "Pagamento do José - Wise (2)");
    assert.equal(receipt.rcBefore, null);
    assert.equal(receipt.rcAfter, null);
    assert.equal(receipt.deliveredAt, null);
    assert.deepEqual(await countOperationRows(player.user.id), { wallet: 1, reward: 1, game: 1, receipt: 1, progress: 1 });
  } finally {
    credit.mock.restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
    await cleanup([player.user.id]);
  }
});
