import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { after, beforeEach } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import { battlePassService } from "./battle-pass.service.js";

// Prisma Client v6 model delegates are lazily-bound Proxies, not plain data
// properties, so direct property assignment is used to stub them (same
// technique as arena-wins.service.test.ts).
function stubMethod<T extends object, K extends keyof T>(target: T, method: K, impl: T[K]) {
  const original = target[method];
  target[method] = impl;
  return () => {
    target[method] = original;
  };
}

const USER_ID = "10000000-0000-0000-0000-000000000001";
const SEASON_ID = "20000000-0000-0000-0000-000000000001";
const originalPremiumEnabled = env.BATTLE_PASS_PREMIUM_ENABLED;

beforeEach(() => {
  env.BATTLE_PASS_PREMIUM_ENABLED = true;
});

after(() => {
  env.BATTLE_PASS_PREMIUM_ENABLED = originalPremiumEnabled;
});

type Row = Record<string, any>;

function buildFakeDb() {
  const orders: Row[] = [];
  const payments: Row[] = [];
  const idempotencyKeys: Row[] = [];
  const entitlements: Row[] = [];
  const auditLogs: Row[] = [];
  let progressRow: Row | null = {
    id: "progress-1",
    userId: USER_ID,
    seasonId: SEASON_ID,
    currentXp: 500,
    currentLevel: 5,
    startedAt: new Date()
  };
  let userRow: Row | null = {
    id: USER_ID,
    email: "user@example.com",
    name: "Usuario Teste",
    status: "active",
    discordUserId: "discord-123",
    emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z")
  };
  let linkedGfAccount: string | null = "GfAccountTeste";

  const restores: Array<() => void> = [];

  restores.push(
    stubMethod(prisma, "$transaction" as any, (async (arg: any) => {
      if (typeof arg === "function") {
        return arg(prisma);
      }
      return Promise.all(arg);
    }) as any)
  );

  restores.push(
    stubMethod(prisma.battlePassSeason, "upsert", (async () => ({
      id: SEASON_ID,
      year: 2026,
      month: 8,
      status: "ACTIVE",
      startsAt: new Date("2026-08-01T00:00:00-03:00"),
      endsAt: new Date("2026-09-01T00:00:00-03:00")
    })) as any)
  );

  restores.push(
    stubMethod(prisma.user, "findUnique", (async () => userRow) as any)
  );

  restores.push(
    stubMethod(prisma.battlePassProgress, "findUnique", (async () => progressRow) as any)
  );

  restores.push(
    stubMethod(prisma.battlePassProgress, "findUniqueOrThrow", (async () => {
      if (!progressRow) throw new Error("progress not found");
      return progressRow;
    }) as any)
  );

  restores.push(
    stubMethod(prisma, "$queryRaw" as any, (async () => []) as any)
  );

  restores.push(
    stubMethod(gameDeliveryService, "findLinkedGfAccountNameTx", (async () => linkedGfAccount) as any)
  );

  restores.push(
    stubMethod(prisma.battlePassReward, "findMany", (async () => []) as any)
  );

  restores.push(
    stubMethod(prisma.battlePassClaim, "findMany", (async () => []) as any)
  );

  restores.push(
    stubMethod(prisma.item, "findMany", (async () => []) as any)
  );

  restores.push(
    stubMethod(prisma.battlePassEntitlement, "findUnique", (async (args: any) => {
      const { userId, seasonId } = args.where.userId_seasonId;
      return entitlements.find((row) => row.userId === userId && row.seasonId === seasonId) ?? null;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.battlePassEntitlement, "upsert", (async (args: any) => {
      const { userId, seasonId } = args.where.userId_seasonId;
      const existing = entitlements.find((entry) => entry.userId === userId && entry.seasonId === seasonId);
      if (existing) {
        Object.assign(existing, args.update);
        return existing;
      }
      const created: Row = { id: randomUUID(), userId, seasonId, ...args.create };
      entitlements.push(created);
      return created;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.idempotencyKey, "findUnique", (async (args: any) => {
      const { scope, key } = args.where.scope_key;
      return idempotencyKeys.find((row) => row.scope === scope && row.key === key) ?? null;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.idempotencyKey, "create", (async (args: any) => {
      const row = { id: randomUUID(), ...args.data };
      idempotencyKeys.push(row);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.idempotencyKey, "update", (async (args: any) => {
      const row = idempotencyKeys.find((entry) => entry.id === args.where.id);
      if (!row) throw new Error("idempotency key not found");
      Object.assign(row, args.data);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.order, "findFirst", (async (args: any) => {
      const where = args.where;
      const match = orders.find((row) => {
        if (row.userId !== where.userId) return false;
        if (where.rewardType && row.rewardType !== where.rewardType) return false;
        if (where.status && row.status !== where.status) return false;
        return true;
      });
      if (!match) return null;
      return { ...match, payment: payments.find((p) => p.id === match.paymentId) ?? null };
    }) as any)
  );

  restores.push(
    stubMethod(prisma.order, "create", (async (args: any) => {
      const row = {
        id: randomUUID(),
        orderNumber: args.data.orderNumber,
        status: args.data.status,
        packageCode: args.data.packageCode,
        packageName: args.data.packageName,
        amountCents: args.data.amountCents,
        currency: args.data.currency,
        rewardType: args.data.rewardType,
        rewardAmount: args.data.rewardAmount,
        expiresAt: args.data.expiresAt,
        metadata: args.data.metadata,
        userId: args.data.userId,
        paymentId: null,
        paidAt: null,
        createdAt: new Date()
      };
      orders.push(row);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.order, "update", (async (args: any) => {
      const row = orders.find((entry) => entry.id === args.where.id);
      if (!row) throw new Error("order not found");
      Object.assign(row, args.data);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.order, "findUnique", (async (args: any) => {
      return orders.find((row) => row.id === args.where.id) ?? null;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.order, "findUniqueOrThrow", (async (args: any) => {
      const row = orders.find((entry) => entry.id === args.where.id);
      if (!row) throw new Error("order not found");
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.payment, "create", (async (args: any) => {
      const row = {
        id: randomUUID(),
        orderId: args.data.orderId,
        userId: args.data.userId,
        status: args.data.status,
        provider: args.data.provider,
        amountCents: args.data.amountCents,
        currency: args.data.currency,
        providerPaymentId: null,
        providerTxid: null,
        createdAt: new Date()
      };
      payments.push(row);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.payment, "update", (async (args: any) => {
      const row = payments.find((entry) => entry.id === args.where.id);
      if (!row) throw new Error("payment not found");
      Object.assign(row, args.data);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.payment, "findUnique", (async (args: any) => {
      const row = payments.find((entry) => entry.id === args.where.id);
      if (!row) return null;
      const order = orders.find((entry) => entry.id === row.orderId) ?? null;
      return { ...row, order };
    }) as any)
  );

  restores.push(
    stubMethod(prisma.payment, "findUniqueOrThrow", (async (args: any) => {
      const row = payments.find((entry) => entry.id === args.where.id);
      if (!row) throw new Error("payment not found");
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.paymentAuditLog, "create", (async (args: any) => {
      const row = { id: randomUUID(), ...args.data };
      auditLogs.push(row);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.paymentAuditLog, "createMany", (async (args: any) => {
      auditLogs.push(...args.data);
      return { count: args.data.length };
    }) as any)
  );

  restores.push(
    stubMethod(prisma.walletTransaction, "create", (async () => {
      throw new Error("wallet transactions should not be created for BATTLE_PASS_PREMIUM orders");
    }) as any)
  );

  return {
    orders,
    payments,
    entitlements,
    auditLogs,
    setUserRow: (row: Row | null) => {
      userRow = row;
    },
    setProgress: (row: Row | null) => {
      progressRow = row;
    },
    setLinkedGfAccount: (value: string | null) => {
      linkedGfAccount = value;
    },
    restore: () => {
      for (const restore of restores) restore();
    }
  };
}

function baseRequestInfo() {
  return {
    ip: "127.0.0.1",
    userAgent: "test-agent",
    requestId: randomUUID(),
    method: "POST",
    path: "/battle-pass/premium/order"
  };
}

test("compra do Passe Premium cria pedido pendente com cobranca Pix da Woovi", async () => {
  const db = buildFakeDb();
  const restorePix = stubMethod(wooviPixService, "createPixCharge", (async (input: any) => ({
    provider: "woovi",
    providerPaymentId: "prov-1",
    providerTransactionId: "txn-1",
    txid: "txid-1",
    locationId: "loc-1",
    status: "pending",
    statusDetail: "ATIVA",
    amountCents: input.amountCents,
    currency: input.currency,
    externalReference: input.orderNumber,
    pixCopiaECola: "00020126...copia-cola",
    qrCodeImage: "data:image/png;base64,abc",
    expiresAt: input.expiresAt
  })) as any);

  try {
    const result = await battlePassService.createPremiumOrder({
      userId: USER_ID,
      idempotencyKey: `test-premium-order:${randomUUID()}`,
      requestInfo: baseRequestInfo()
    });

    assert.equal(result.statusCode, 201);
    assert.equal(result.body.order.rewardType, "BATTLE_PASS_PREMIUM");
    assert.equal(result.body.order.amountCents, 5000);
    assert.equal(result.body.payment.provider, "woovi");
    assert.equal(result.body.pix.pixCopiaECola, "00020126...copia-cola");
    assert.equal(db.orders.length, 1);
    assert.equal(db.orders[0]!.metadata.battlePassSeasonId, SEASON_ID);
    assert.equal(
      db.orders[0]!.metadata.revenueSource,
      "BATTLE_PASS",
      "pedido do Passe Premium deve gravar revenueSource explicitamente para aparecer nos relatorios financeiros"
    );
  } finally {
    restorePix();
    db.restore();
  }
});

test("compra do Passe Premium e bloqueada quando a flag esta desativada", async () => {
  const db = buildFakeDb();
  env.BATTLE_PASS_PREMIUM_ENABLED = false;

  try {
    await assert.rejects(
      battlePassService.createPremiumOrder({
        userId: USER_ID,
        idempotencyKey: `test-premium-order:${randomUUID()}`,
        requestInfo: baseRequestInfo()
      }),
      (error: any) =>
        error.statusCode === 404 && error.code === "BATTLE_PASS_PREMIUM_DISABLED"
    );
    assert.equal(db.orders.length, 0);
  } finally {
    db.restore();
  }
});

test("compra do Passe Premium e bloqueada sem conta do jogo vinculada", async () => {
  const db = buildFakeDb();
  db.setLinkedGfAccount(null);

  try {
    await assert.rejects(
      battlePassService.createPremiumOrder({
        userId: USER_ID,
        idempotencyKey: `test-premium-order:${randomUUID()}`,
        requestInfo: baseRequestInfo()
      }),
      (error: any) => error.code === "GAME_ACCOUNT_NOT_LINKED"
    );
  } finally {
    db.restore();
  }
});

test("compra do Passe Premium e bloqueada quando ja existe entitlement ACTIVE", async () => {
  const db = buildFakeDb();
  db.entitlements.push({
    id: randomUUID(),
    userId: USER_ID,
    seasonId: SEASON_ID,
    status: "ACTIVE",
    orderId: null,
    activatedAt: new Date()
  });

  try {
    await assert.rejects(
      battlePassService.createPremiumOrder({
        userId: USER_ID,
        idempotencyKey: `test-premium-order:${randomUUID()}`,
        requestInfo: baseRequestInfo()
      }),
      (error: any) => error.code === "BATTLE_PASS_PREMIUM_ALREADY_ACTIVE"
    );
  } finally {
    db.restore();
  }
});

test("webhook duplicado de um pedido Premium nao cria entitlement duplicado (idempotente)", async () => {
  const db = buildFakeDb();
  const restorePix = stubMethod(wooviPixService, "createPixCharge", (async (input: any) => ({
    provider: "woovi",
    providerPaymentId: "prov-2",
    providerTransactionId: "txn-2",
    txid: "txid-2",
    locationId: "loc-2",
    status: "pending",
    statusDetail: "ATIVA",
    amountCents: input.amountCents,
    currency: input.currency,
    externalReference: input.orderNumber,
    pixCopiaECola: "copia-cola-2",
    qrCodeImage: "data:image/png;base64,xyz",
    expiresAt: input.expiresAt
  })) as any);

  const restoreFindUniquePayment = stubMethod(prisma.payment, "findUnique", (async (args: any) => {
    const row = db.payments.find((entry) => entry.id === args.where.id);
    if (!row) return null;
    const order = db.orders.find((entry) => entry.id === row.orderId) ?? null;
    return { ...row, order };
  }) as any);

  try {
    const created = await battlePassService.createPremiumOrder({
      userId: USER_ID,
      idempotencyKey: `test-premium-order:${randomUUID()}`,
      requestInfo: baseRequestInfo()
    });

    const paymentId = db.payments[0]!.id;

    const { ordersService } = await import("../orders/orders.service.js");

    const firstApproval = await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId,
      providerPaymentId: "prov-2",
      providerEventId: "event-1",
      rawProviderStatus: "CONCLUIDA"
    });
    assert.equal(firstApproval.alreadyApproved, false);
    assert.equal(db.entitlements.length, 1);
    assert.equal(db.entitlements[0]!.status, "ACTIVE");

    // Retried/duplicate webhook delivery for the same payment: the existing
    // `payment.status === "approved"` early-return guard makes this a no-op.
    const secondApproval = await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId,
      providerPaymentId: "prov-2",
      providerEventId: "event-1-retry",
      rawProviderStatus: "CONCLUIDA"
    });
    assert.equal(secondApproval.alreadyApproved, true);
    assert.equal(db.entitlements.length, 1, "no duplicate entitlement row should be created");

    assert.ok(created.body.order.id);
  } finally {
    restorePix();
    restoreFindUniquePayment();
    db.restore();
  }
});

test("webhook Woovi confirmado honra pedido e pagamento expirados sem limite de tempo", async () => {
  const db = buildFakeDb();
  const restorePix = stubMethod(wooviPixService, "createPixCharge", (async (input: any) => ({
    provider: "woovi",
    providerPaymentId: "prov-late",
    providerTransactionId: "txn-late",
    txid: "txid-late",
    locationId: "loc-late",
    status: "pending",
    statusDetail: "ATIVA",
    amountCents: input.amountCents,
    currency: input.currency,
    externalReference: input.orderNumber,
    pixCopiaECola: "copia-cola-late",
    qrCodeImage: null,
    expiresAt: input.expiresAt
  })) as any);

  try {
    await battlePassService.createPremiumOrder({
      userId: USER_ID,
      idempotencyKey: `test-premium-late:${randomUUID()}`,
      requestInfo: baseRequestInfo()
    });

    const order = db.orders[0]!;
    const payment = db.payments[0]!;
    order.status = "expired";
    order.expiresAt = new Date("2020-01-01T00:00:00.000Z");
    payment.status = "expired";

    const { ordersService } = await import("../orders/orders.service.js");
    const approval = await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId: payment.id,
      providerPaymentId: "prov-late",
      providerEventId: "event-late",
      rawProviderStatus: "COMPLETED"
    });

    assert.equal(approval.alreadyApproved, false);
    assert.equal(order.status, "paid");
    assert.equal(payment.status, "approved");
    assert.equal(db.entitlements.length, 1);
    assert.ok(
      db.auditLogs.some((entry) => entry.eventType === "PAYMENT_APPROVE_LATE_CONFIRMED"),
      "pagamento tardio deve ficar explicitamente auditado"
    );
  } finally {
    restorePix();
    db.restore();
  }
});

test("apos compra do Premium, resgate retroativo de nivel ja alcancado funciona (sem checagem temporal)", async () => {
  const db = buildFakeDb();
  env.BATTLE_PASS_PREMIUM_ENABLED = false;
  db.entitlements.push({
    id: randomUUID(),
    userId: USER_ID,
    seasonId: SEASON_ID,
    status: "ACTIVE",
    orderId: "some-order-id",
    activatedAt: new Date()
  });
  // O usuario ja alcancou o nivel 5 (progress.currentLevel = 5) ANTES da compra.
  db.setProgress({
    id: "progress-1",
    userId: USER_ID,
    seasonId: SEASON_ID,
    currentXp: 500,
    currentLevel: 5,
    startedAt: new Date()
  });

  const claimedLevel = 3;
  const reward = {
    id: "reward-1",
    seasonId: SEASON_ID,
    level: claimedLevel,
    track: "PREMIUM",
    rewardType: "ITEM",
    itemId: 42,
    quantity: 1
  };

  let claimRow: Row | null = null;
  const restoreRewardFind = stubMethod(prisma.battlePassReward, "findUnique", (async () => reward) as any);
  const restoreClaimFind = stubMethod(prisma.battlePassClaim, "findUnique", (async () => null) as any);
  const restoreClaimCreate = stubMethod(prisma.battlePassClaim, "create", (async (args: any) => {
    claimRow = { id: "claim-1", ...args.data };
    return claimRow;
  }) as any);
  const restoreClaimUpdate = stubMethod(prisma.battlePassClaim, "update", (async (args: any) => {
    if (!claimRow) throw new Error("claim not found");
    Object.assign(claimRow, args.data);
    return claimRow;
  }) as any);
  const restoreRewardDeliveryCreate = stubMethod(prisma.rewardDelivery, "create", (async (args: any) => ({
    id: "reward-delivery-1",
    ...args.data
  })) as any);
  const restoreCreateBpItemDelivery = stubMethod(gameDeliveryService, "createBattlePassItemDeliveryTx", (async () => ({
    id: "game-delivery-1",
    status: "pending",
    lastError: null
  })) as any);
  const restoreProcessDelivery = stubMethod(gameDeliveryService, "processDeliveryById", (async () => undefined) as any);

  try {
    const result = await battlePassService.claimReward({
      userId: USER_ID,
      level: claimedLevel,
      track: "PREMIUM",
      idempotencyKey: `test-claim:${randomUUID()}`,
      requestInfo: { requestId: randomUUID() }
    });

    assert.equal(result.claim.level, claimedLevel);
    assert.equal(result.claim.track, "PREMIUM");
  } finally {
    restoreRewardFind();
    restoreClaimFind();
    restoreClaimCreate();
    restoreClaimUpdate();
    restoreRewardDeliveryCreate();
    restoreCreateBpItemDelivery();
    restoreProcessDelivery();
    db.restore();
  }
});

test("claimReward nunca escreve no catalogo administrativo (upsert/create/update de BattlePassReward)", async () => {
  const db = buildFakeDb();

  const claimedLevel = 2;
  const reward = {
    id: "reward-1",
    seasonId: SEASON_ID,
    level: claimedLevel,
    track: "FREE",
    rewardType: "ITEM",
    itemId: 42,
    quantity: 1
  };

  let claimRow: Row | null = null;
  const restoreRewardFind = stubMethod(prisma.battlePassReward, "findUnique", (async () => reward) as any);
  const rewardWriteCalls: unknown[] = [];
  const restoreRewardUpsert = stubMethod(prisma.battlePassReward, "upsert", (async (args: unknown) => {
    rewardWriteCalls.push(args);
    throw new Error("battlePassReward.upsert nao deveria ser chamado a partir de claimReward");
  }) as any);
  const restoreRewardCreate = stubMethod(prisma.battlePassReward, "create", (async (args: unknown) => {
    rewardWriteCalls.push(args);
    throw new Error("battlePassReward.create nao deveria ser chamado a partir de claimReward");
  }) as any);
  const restoreRewardUpdate = stubMethod(prisma.battlePassReward, "update", (async (args: unknown) => {
    rewardWriteCalls.push(args);
    throw new Error("battlePassReward.update nao deveria ser chamado a partir de claimReward");
  }) as any);
  const restoreClaimFind = stubMethod(prisma.battlePassClaim, "findUnique", (async () => null) as any);
  const restoreClaimCreate = stubMethod(prisma.battlePassClaim, "create", (async (args: any) => {
    claimRow = { id: "claim-1", ...args.data };
    return claimRow;
  }) as any);
  const restoreClaimUpdate = stubMethod(prisma.battlePassClaim, "update", (async (args: any) => {
    if (!claimRow) throw new Error("claim not found");
    Object.assign(claimRow, args.data);
    return claimRow;
  }) as any);
  const restoreRewardDeliveryCreate = stubMethod(prisma.rewardDelivery, "create", (async (args: any) => ({
    id: "reward-delivery-1",
    ...args.data
  })) as any);
  const restoreCreateBpItemDelivery = stubMethod(gameDeliveryService, "createBattlePassItemDeliveryTx", (async () => ({
    id: "game-delivery-1",
    status: "pending",
    lastError: null
  })) as any);
  const restoreProcessDelivery = stubMethod(gameDeliveryService, "processDeliveryById", (async () => undefined) as any);

  try {
    const result = await battlePassService.claimReward({
      userId: USER_ID,
      level: claimedLevel,
      track: "FREE",
      idempotencyKey: `test-claim:${randomUUID()}`,
      requestInfo: { requestId: randomUUID() }
    });

    assert.equal(result.claim.level, claimedLevel);
    assert.equal(result.claim.track, "FREE");
    assert.equal(rewardWriteCalls.length, 0);
  } finally {
    restoreRewardFind();
    restoreRewardUpsert();
    restoreRewardCreate();
    restoreRewardUpdate();
    restoreClaimFind();
    restoreClaimCreate();
    restoreClaimUpdate();
    restoreRewardDeliveryCreate();
    restoreCreateBpItemDelivery();
    restoreProcessDelivery();
    db.restore();
  }
});
