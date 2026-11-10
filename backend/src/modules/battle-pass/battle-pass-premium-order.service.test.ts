import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { AsyncLocalStorage } from "node:async_hooks";
import test, { after, beforeEach } from "node:test";

import { Prisma } from "@prisma/client";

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

// Simula os locks do Postgres (SELECT ... FOR UPDATE e pg_advisory_xact_lock): cada
// chave e um mutex liberado no fim da "transacao" (AsyncLocalStorage identifica a
// transacao corrente, ja que o fake passa o proprio prisma como tx).
function createLockManager() {
  const tails = new Map<string, Promise<void>>();
  const storage = new AsyncLocalStorage<{ releases: Array<() => void>; held: Set<string> }>();
  return {
    async runTransaction<T>(fn: () => Promise<T>) {
      const context = { releases: [] as Array<() => void>, held: new Set<string>() };
      try {
        return await storage.run(context, fn);
      } finally {
        for (const release of context.releases.reverse()) release();
      }
    },
    async lock(key: string) {
      const context = storage.getStore();
      if (!context || context.held.has(key)) return;
      const previous = tails.get(key) ?? Promise.resolve();
      let release!: () => void;
      const current = new Promise<void>((resolve) => {
        release = resolve;
      });
      tails.set(key, previous.then(() => current));
      await previous;
      context.held.add(key);
      context.releases.push(release);
    }
  };
}

function matchesStatus(value: string, filter: any) {
  if (filter === undefined) return true;
  if (typeof filter === "string") return value === filter;
  if (filter && Array.isArray(filter.in)) return filter.in.includes(value);
  return true;
}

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

  const locks = createLockManager();

  restores.push(
    stubMethod(prisma, "$transaction" as any, (async (arg: any) => {
      if (typeof arg === "function") {
        return locks.runTransaction(() => arg(prisma));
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
    stubMethod(prisma, "$queryRaw" as any, (async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = Array.isArray(strings) ? strings.join("?") : String(strings);
      if (sql.includes("FOR UPDATE") || sql.includes("pg_advisory_xact_lock")) {
        await locks.lock(`${sql}:${values.join(":")}`);
      }
      return [];
    }) as any)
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
      if (idempotencyKeys.some((entry) => entry.scope === args.data.scope && entry.key === args.data.key)) {
        throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", {
          code: "P2002",
          clientVersion: "test"
        });
      }
      const row = { id: randomUUID(), ...args.data };
      idempotencyKeys.push(row);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.idempotencyKey, "createMany", (async (args: any) => {
      let count = 0;
      for (const data of args.data) {
        if (idempotencyKeys.some((entry) => entry.scope === data.scope && entry.key === data.key)) {
          if (args.skipDuplicates) continue;
          throw new Prisma.PrismaClientKnownRequestError("Unique constraint failed", { code: "P2002", clientVersion: "test" });
        }
        idempotencyKeys.push({ id: randomUUID(), ...data });
        count += 1;
      }
      return { count };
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
        pixCopyPaste: null,
        qrCodeData: null,
        expiresAt: null,
        failureReason: null,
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

  function paymentOf(order: Row) {
    return payments.find((p) => p.id === order.paymentId) ?? null;
  }

  function matchesOrder(row: Row, where: any) {
    if (where.userId && row.userId !== where.userId) return false;
    if (where.rewardType && row.rewardType !== where.rewardType) return false;
    if (!matchesStatus(row.status, where.status)) return false;
    if (where.metadata?.path?.[0] === "battlePassSeasonId" && row.metadata?.battlePassSeasonId !== where.metadata.equals) {
      return false;
    }
    if (where.createdAt?.gte && row.createdAt < where.createdAt.gte) return false;
    if (where.createdAt?.lte && row.createdAt > where.createdAt.lte) return false;
    const paymentFilter = where.payment?.is;
    if (paymentFilter) {
      const payment = paymentOf(row);
      if (!payment) return false;
      if (paymentFilter.provider && payment.provider !== paymentFilter.provider) return false;
      if (!matchesStatus(payment.status, paymentFilter.status)) return false;
      if (paymentFilter.OR && !payment.providerPaymentId && !payment.providerTxid) return false;
    }
    return true;
  }

  restores.push(
    stubMethod(prisma.order, "findMany", (async (args: any) => {
      const rows = orders
        .filter((row) => matchesOrder(row, args.where ?? {}))
        .sort((a, b) => {
          const direction = args.orderBy?.createdAt === "asc" ? 1 : -1;
          return (a.createdAt.getTime() - b.createdAt.getTime()) * direction;
        })
        .slice(0, args.take ?? undefined);
      return rows.map((row) => ({ ...row, payment: paymentOf(row) }));
    }) as any)
  );

  restores.push(
    stubMethod(prisma.order, "updateMany", (async (args: any) => {
      let count = 0;
      for (const row of orders) {
        if (row.id !== args.where.id || !matchesStatus(row.status, args.where.status)) continue;
        Object.assign(row, args.data);
        count += 1;
      }
      return { count };
    }) as any)
  );

  restores.push(
    stubMethod(prisma.payment, "updateMany", (async (args: any) => {
      let count = 0;
      for (const row of payments) {
        if (row.id !== args.where.id || !matchesStatus(row.status, args.where.status)) continue;
        Object.assign(row, args.data);
        count += 1;
      }
      return { count };
    }) as any)
  );

  restores.push(
    stubMethod(prisma.idempotencyKey, "findMany", (async (args: any) => {
      return idempotencyKeys.filter(
        (row) => row.scope === args.where.scope && (!args.where.key?.in || args.where.key.in.includes(row.key))
      );
    }) as any)
  );

  restores.push(
    stubMethod(prisma.idempotencyKey, "upsert", (async (args: any) => {
      const { scope, key } = args.where.scope_key;
      const existing = idempotencyKeys.find((row) => row.scope === scope && row.key === key);
      if (existing) {
        Object.assign(existing, args.update);
        return existing;
      }
      const row = { id: randomUUID(), ...args.create };
      idempotencyKeys.push(row);
      return row;
    }) as any)
  );

  restores.push(
    stubMethod(prisma.idempotencyKey, "updateMany", (async (args: any) => {
      let count = 0;
      for (const row of idempotencyKeys) {
        if (row.scope !== args.where.scope || row.key !== args.where.key) continue;
        if (args.where.requestHash && row.requestHash !== args.where.requestHash) continue;
        if (args.where.OR) {
          const now = args.where.OR[1]?.lockedUntil?.lte;
          const free = row.lockedUntil === null || row.lockedUntil === undefined || (now && row.lockedUntil <= now);
          if (!free) continue;
        }
        Object.assign(row, args.data);
        count += 1;
      }
      return { count };
    }) as any)
  );

  return {
    orders,
    payments,
    entitlements,
    auditLogs,
    idempotencyKeys,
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

// ---------------------------------------------------------------------------
// Recuperacao de cobrancas pendentes, prevencao de duplicidade e reconciliacao.
// Nenhum teste chama a Woovi de verdade: createPixCharge/getPixCharge sao stubs.
// ---------------------------------------------------------------------------

type ChargeStatus = "pending" | "approved" | "expired" | "cancelled" | "unknown";

function stubWoovi(options: {
  getStatus?: (orderId: string) => ChargeStatus | Error;
  getAmount?: (orderId: string) => number | null;
} = {}) {
  const createCalls: any[] = [];
  const getCalls: string[] = [];
  const restores = [
    stubMethod(wooviPixService, "isEnabled", (() => true) as any),
    stubMethod(wooviPixService, "createPixCharge", (async (input: any) => {
      createCalls.push(input);
      return {
        provider: "woovi",
        providerPaymentId: input.orderId,
        providerTransactionId: `txn-${input.orderId}`,
        txid: `txn-${input.orderId}`,
        locationId: null,
        status: "pending",
        statusDetail: "ACTIVE",
        amountCents: input.amountCents,
        currency: input.currency,
        externalReference: input.orderId,
        pixCopiaECola: `copia-cola-${input.orderId}`,
        qrCodeImage: `qr-${input.orderId}`,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000)
      };
    }) as any),
    stubMethod(wooviPixService, "getPixCharge", (async (input: any) => {
      const orderId = input.providerPaymentId as string;
      getCalls.push(orderId);
      const status = options.getStatus?.(orderId) ?? "pending";
      if (status instanceof Error) throw status;
      return {
        provider: "woovi",
        providerPaymentId: orderId,
        providerTransactionId: `txn-${orderId}`,
        txid: `txn-${orderId}`,
        locationId: null,
        status,
        statusDetail: status.toUpperCase(),
        amountCents: options.getAmount ? options.getAmount(orderId) : 5000,
        currency: "BRL",
        externalReference: orderId,
        pixCopiaECola: `copia-cola-${orderId}`,
        qrCodeImage: `qr-${orderId}`,
        expiresAt: new Date(Date.now() + 24 * 60 * 60 * 1000),
        metadata: {}
      };
    }) as any)
  ];
  return {
    createCalls,
    getCalls,
    restore: () => {
      for (const restore of restores) restore();
    }
  };
}

async function createOrder() {
  const result = await battlePassService.createPremiumOrder({
    userId: USER_ID,
    idempotencyKey: `test-premium:${randomUUID()}`,
    requestInfo: baseRequestInfo()
  });
  return result as { statusCode: number; body: any };
}

async function expectAppError(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: any) => {
    assert.equal(error.code, code);
    return true;
  });
}

async function loadReconciliation() {
  const { battlePassPremiumReconciliationService } = await import("./battle-pass-premium-reconciliation.service.js");
  return battlePassPremiumReconciliationService;
}

test("preco do Premium e 5000 centavos no backend e e o valor enviado a Woovi", async () => {
  const { BATTLE_PASS_PREMIUM_PRICE_CENTS } = await import("./battle-pass.logic.js");
  assert.equal(BATTLE_PASS_PREMIUM_PRICE_CENTS, 5000);

  const db = buildFakeDb();
  const woovi = stubWoovi();
  try {
    const result = await createOrder();
    assert.equal(woovi.createCalls.length, 1);
    assert.equal(woovi.createCalls[0].amountCents, 5000);
    assert.equal(woovi.createCalls[0].currency, "BRL");
    assert.equal(db.orders[0]!.amountCents, 5000);
    assert.equal(db.payments[0]!.amountCents, 5000);
    assert.equal(result.body.order.amountCents, 5000);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("corpo da compra Premium nao aceita preco vindo do frontend", async () => {
  const { battlePassEmptyBodySchema } = await import("./battle-pass.schemas.js");
  assert.throws(() => battlePassEmptyBodySchema.parse({ amountCents: 1 }));
  assert.throws(() => battlePassEmptyBodySchema.parse({ seasonId: SEASON_ID }));
  assert.deepEqual(battlePassEmptyBodySchema.parse({}), {});
});

test("Pix pendente e reaproveitado: nova tentativa (outra Idempotency-Key) nao cria outra cobranca", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi({ getStatus: () => "pending" });
  try {
    const first = await createOrder();
    // Fechar e reabrir o modal gera outro clique com outra Idempotency-Key.
    const second = await createOrder();
    const third = await createOrder();

    assert.equal(db.orders.length, 1);
    assert.equal(woovi.createCalls.length, 1, "somente uma cobranca criada na Woovi");
    assert.equal(second.statusCode, 200);
    assert.equal(second.body.order.id, first.body.order.id);
    assert.equal(third.body.order.id, first.body.order.id);
    assert.equal(second.body.pix.pixCopiaECola, first.body.pix.pixCopiaECola);
    assert.ok(woovi.getCalls.length >= 2, "estado real conferido na Woovi antes de reaproveitar");
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("recuperacao apos fechar o navegador devolve o Pix pendente somente da propria conta", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi({ getStatus: () => "pending" });
  try {
    const created = await createOrder();

    const recovered = await battlePassService.getPendingPremiumOrder(USER_ID);
    assert.equal(recovered.state, "pending");
    assert.equal(recovered.order?.order.id, created.body.order.id);
    assert.equal(recovered.order?.order.amountCents, 5000);
    assert.equal(recovered.order?.pix.pixCopiaECola, created.body.pix.pixCopiaECola);
    assert.equal(recovered.order?.pix.qrCodeImage, created.body.pix.qrCodeImage);
    assert.ok(recovered.order?.pix.expiresAt);
    assert.equal(woovi.createCalls.length, 1, "recuperacao nunca cria cobranca");

    const otherUser = await battlePassService.getPendingPremiumOrder("10000000-0000-0000-0000-000000000099");
    assert.equal(otherUser.state, "none");
    assert.equal(otherUser.order, null);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("sem compra pendente a recuperacao informa 'none' e a compra segue normalmente", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi();
  try {
    const recovered = await battlePassService.getPendingPremiumOrder(USER_ID);
    assert.equal(recovered.state, "none");
    await createOrder();
    assert.equal(db.orders.length, 1);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("duas requisicoes simultaneas nao criam dois pedidos nem cobrancas distintas", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi({ getStatus: () => "pending" });
  try {
    const results = await Promise.all([createOrder(), createOrder(), createOrder()]);

    assert.equal(db.orders.length, 1, "um unico pedido Premium");
    assert.equal(db.payments.length, 1);
    const orderIds = new Set(results.map((result) => result.body.order.id));
    assert.equal(orderIds.size, 1);
    // Mesmo que a criacao seja tentada de novo, o correlationID (ID do pedido) e o
    // mesmo: a Woovi mantem uma unica cobranca.
    assert.ok(woovi.createCalls.every((call) => call.orderId === db.orders[0]!.id));
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("cobranca realmente expirada na Woovi e substituida com seguranca", async () => {
  const db = buildFakeDb();
  let firstOrderId = "";
  const woovi = stubWoovi({ getStatus: (orderId) => (orderId === firstOrderId ? "expired" : "pending") });
  try {
    const first = await createOrder();
    firstOrderId = first.body.order.id;

    const second = await createOrder();
    assert.notEqual(second.body.order.id, firstOrderId);
    assert.equal(db.orders.length, 2);
    assert.equal(db.orders.find((order) => order.id === firstOrderId)!.status, "expired");
    assert.equal(db.payments.find((payment) => payment.orderId === firstOrderId)!.status, "expired");
    assert.ok(db.auditLogs.some((log) => log.eventType === "BATTLE_PASS_PREMIUM_CHARGE_CLOSED_BY_PROVIDER"));
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("prazo local vencido nao basta: cobranca ainda ativa na Woovi e reaproveitada", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi({ getStatus: () => "pending" });
  try {
    const first = await createOrder();
    db.orders[0]!.expiresAt = new Date("2020-01-01T00:00:00.000Z");

    const second = await createOrder();
    assert.equal(second.body.order.id, first.body.order.id);
    assert.equal(db.orders.length, 1);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("falha ou status desconhecido na Woovi nao gera nova cobranca automaticamente", async () => {
  for (const failure of [new Error("timeout"), "unknown" as const]) {
    const db = buildFakeDb();
    let failing = false;
    const woovi = stubWoovi({ getStatus: () => (failing ? failure : "pending") });
    try {
      await createOrder();
      failing = true;

      await expectAppError(createOrder(), "BATTLE_PASS_PREMIUM_PAYMENT_CHECK_UNAVAILABLE");
      assert.equal(db.orders.length, 1);
      assert.equal(woovi.createCalls.length, 1);
      assert.equal(db.orders[0]!.status, "pending_payment", "falha de consulta nao fecha a cobranca");

      const recovered = await battlePassService.getPendingPremiumOrder(USER_ID);
      assert.equal(recovered.state, "unavailable");
    } finally {
      woovi.restore();
      db.restore();
    }
  }
});

test("pagamento retido (approved_held) bloqueia nova cobranca", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi();
  try {
    await createOrder();
    db.orders[0]!.status = "approved_held";
    db.payments[0]!.status = "approved_held";

    await expectAppError(createOrder(), "BATTLE_PASS_PREMIUM_PAYMENT_HELD");
    assert.equal(db.orders.length, 1);
    assert.equal(db.entitlements.length, 0, "retencao nunca concede Premium");
    const recovered = await battlePassService.getPendingPremiumOrder(USER_ID);
    assert.equal(recovered.state, "held");
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("pagamento ja concluido na Woovi e aprovado pelo servico central em vez de gerar novo Pix", async () => {
  const db = buildFakeDb();
  let paid = false;
  const woovi = stubWoovi({ getStatus: () => (paid ? "approved" : "pending") });
  try {
    await createOrder();
    paid = true;

    await expectAppError(createOrder(), "BATTLE_PASS_PREMIUM_ALREADY_ACTIVE");
    assert.equal(db.orders.length, 1);
    assert.equal(db.orders[0]!.status, "paid");
    assert.equal(db.entitlements.length, 1);
    assert.equal(db.entitlements[0]!.status, "ACTIVE");
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("pagamento confirmado de conta suspensa fica retido na reconciliacao, sem Premium", async () => {
  const db = buildFakeDb();
  let paid = false;
  const woovi = stubWoovi({ getStatus: () => (paid ? "approved" : "pending") });
  try {
    await createOrder();
    paid = true;
    db.orders[0]!.createdAt = new Date(Date.now() - 10 * 60 * 1000);
    db.setUserRow({
      id: USER_ID,
      email: "user@example.com",
      name: "Usuario Teste",
      status: "suspended",
      discordUserId: "discord-123",
      emailVerifiedAt: new Date("2026-01-01T00:00:00.000Z")
    });

    const summary = await (await loadReconciliation()).runOnce();

    assert.equal(summary.held, 1);
    assert.equal(db.orders[0]!.status, "approved_held");
    assert.equal(db.entitlements.length, 0);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("pagamento de outra temporada libera somente aquela temporada", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi();
  const OTHER_SEASON = "20000000-0000-0000-0000-000000000077";
  try {
    await createOrder();
    db.orders[0]!.metadata = { ...db.orders[0]!.metadata, battlePassSeasonId: OTHER_SEASON };

    const { ordersService } = await import("../orders/orders.service.js");
    await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId: db.payments[0]!.id,
      providerPaymentId: db.orders[0]!.id,
      providerEventId: "event-other-season",
      rawProviderStatus: "COMPLETED"
    });

    assert.equal(db.entitlements.length, 1);
    assert.equal(db.entitlements[0]!.seasonId, OTHER_SEASON);
    assert.ok(!db.entitlements.some((row) => row.seasonId === SEASON_ID), "temporada atual continua sem Premium");
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("segunda cobranca paga e marcada como duplicidade financeira sem conceder Premium de novo", async () => {
  const db = buildFakeDb();
  let firstOrderId = "";
  const woovi = stubWoovi({ getStatus: (orderId) => (orderId === firstOrderId ? "expired" : "pending") });
  try {
    // Cenario forcado: existiram duas cobrancas (ex.: dados anteriores a esta
    // protecao) e ambas foram pagas.
    const first = await createOrder();
    firstOrderId = first.body.order.id;
    await createOrder();
    const firstPayment = db.payments.find((payment) => payment.orderId === firstOrderId)!;
    const secondPayment = db.payments.find((payment) => payment.orderId !== firstOrderId)!;

    const { ordersService } = await import("../orders/orders.service.js");
    await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId: secondPayment.id,
      providerPaymentId: secondPayment.orderId,
      providerEventId: "event-second",
      rawProviderStatus: "COMPLETED"
    });
    const duplicate = await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId: firstPayment.id,
      providerPaymentId: firstOrderId,
      providerEventId: "event-first-late",
      rawProviderStatus: "COMPLETED"
    });

    assert.equal((duplicate as any).duplicatePremiumPayment, true);
    assert.equal(db.entitlements.length, 1);
    assert.equal(db.entitlements[0]!.orderId, secondPayment.orderId, "entitlement nao e reatribuido");
    assert.equal(firstPayment.status, "approved", "registro financeiro preservado");
    assert.equal(firstPayment.failureReason, "duplicate_battle_pass_premium_payment");
    const firstOrder = db.orders.find((order) => order.id === firstOrderId)!;
    assert.equal(firstOrder.metadata.duplicatePremiumPayment, true);
    assert.equal(firstOrder.metadata.duplicateOfOrderId, secondPayment.orderId);
    const audit = db.auditLogs.find((log) => log.eventType === "BATTLE_PASS_PREMIUM_DUPLICATE_PAYMENT");
    assert.ok(audit);
    assert.equal(audit.metadata.duplicateOrderId, firstOrderId);
    assert.equal(audit.metadata.activeOrderId, secondPayment.orderId);
    assert.equal(audit.metadata.amountCents, 5000);
    assert.equal(audit.metadata.seasonId, SEASON_ID);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("reconciliacao libera o Premium quando o webhook nao chegou", async () => {
  const db = buildFakeDb();
  let paid = false;
  const woovi = stubWoovi({ getStatus: () => (paid ? "approved" : "pending") });
  try {
    await createOrder();
    db.orders[0]!.createdAt = new Date(Date.now() - 10 * 60 * 1000);
    paid = true;

    const reconciliation = await loadReconciliation();
    const summary = await reconciliation.runOnce();

    assert.equal(summary.checked, 1);
    assert.equal(summary.approved, 1);
    assert.equal(db.orders[0]!.status, "paid");
    assert.equal(db.entitlements.length, 1);
    assert.equal(db.entitlements[0]!.orderId, db.orders[0]!.id);

    // Pedido resolvido nao e processado de novo.
    const again = await reconciliation.runOnce();
    assert.equal(again.checked, 0);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("webhook e reconciliacao simultaneos aprovam uma unica vez", async () => {
  const db = buildFakeDb();
  let paid = false;
  const woovi = stubWoovi({ getStatus: () => (paid ? "approved" : "pending") });
  try {
    await createOrder();
    db.orders[0]!.createdAt = new Date(Date.now() - 10 * 60 * 1000);
    paid = true;

    const { ordersService } = await import("../orders/orders.service.js");
    const reconciliation = await loadReconciliation();
    await Promise.all([
      ordersService.approvePaymentFromVerifiedWebhook({
        paymentId: db.payments[0]!.id,
        providerPaymentId: db.orders[0]!.id,
        providerEventId: "event-webhook",
        rawProviderStatus: "COMPLETED"
      }),
      reconciliation.runOnce()
    ]);

    assert.equal(db.entitlements.length, 1);
    const approvals = db.auditLogs.filter((log) => log.eventType === "BATTLE_PASS_PREMIUM_ENTITLEMENT_ACTIVATED");
    assert.equal(approvals.length, 1, "Premium ativado uma unica vez");
    assert.ok(!db.auditLogs.some((log) => log.eventType === "BATTLE_PASS_PREMIUM_DUPLICATE_PAYMENT"));
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("falha da Woovi na reconciliacao nao libera Premium, nao fecha a cobranca e aplica backoff", async () => {
  const db = buildFakeDb();
  let failing = false;
  const woovi = stubWoovi({ getStatus: () => (failing ? new Error("503") : "pending") });
  try {
    await createOrder();
    db.orders[0]!.createdAt = new Date(Date.now() - 10 * 60 * 1000);
    failing = true;

    const reconciliation = await loadReconciliation();
    const summary = await reconciliation.runOnce();

    assert.equal(summary.providerFailures, 1);
    assert.equal(db.entitlements.length, 0);
    assert.equal(db.orders[0]!.status, "pending_payment");
    assert.equal(db.payments[0]!.status, "pending");
    const state = db.idempotencyKeys.find((row) => row.scope === "battle_pass_premium_reconcile");
    assert.ok(state);
    assert.equal(state.responseBody.failures, 1);
    assert.ok(new Date(state.responseBody.nextAttemptAt).getTime() > Date.now());

    // Dentro do backoff o pedido nao e consultado de novo.
    const callsBefore = woovi.getCalls.length;
    const again = await reconciliation.runOnce();
    assert.equal(again.checked, 0);
    assert.equal(woovi.getCalls.length, callsBefore);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("valor divergente na Woovi nao libera Premium", async () => {
  const db = buildFakeDb();
  let paid = false;
  const woovi = stubWoovi({
    getStatus: () => (paid ? "approved" : "pending"),
    getAmount: () => (paid ? 100 : 5000)
  });
  try {
    await createOrder();
    db.orders[0]!.createdAt = new Date(Date.now() - 10 * 60 * 1000);
    paid = true;

    const summary = await (await loadReconciliation()).runOnce();

    assert.equal(summary.unresolved, 1);
    assert.equal(db.entitlements.length, 0);
    assert.equal(db.orders[0]!.status, "pending_payment");
    assert.ok(db.auditLogs.some((log) => log.eventType === "BATTLE_PASS_PREMIUM_CHARGE_MISMATCH"));
    await expectAppError(createOrder(), "BATTLE_PASS_PREMIUM_PAYMENT_CHECK_UNAVAILABLE");
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("cobranca vinculada a outra conta nao libera Premium (identidade conferida)", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi({ getStatus: () => "approved" });
  try {
    await createOrder();
    db.payments[0]!.userId = "10000000-0000-0000-0000-000000000099";
    const { verifyPremiumChargeWithProvider } = await import("./battle-pass-premium-payment.service.js");
    const order = { ...db.orders[0]!, payment: db.payments[0]! };
    const result = await verifyPremiumChargeWithProvider(order as any, "test");

    assert.equal(result.kind, "unresolved");
    assert.equal(db.entitlements.length, 0);
    assert.equal(db.orders[0]!.status, "pending_payment");
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("lease da reconciliacao impede execucoes concorrentes e e retomado apos vencer", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi();
  try {
    db.idempotencyKeys.push({
      id: randomUUID(),
      scope: "job_lease",
      key: "battle_pass_premium_reconciliation",
      requestHash: "other-instance",
      status: "processing",
      lockedUntil: new Date(Date.now() + 60_000)
    });
    const reconciliation = await loadReconciliation();
    const summary = await reconciliation.runOnce();
    assert.equal(summary.skipped, "locked");

    db.idempotencyKeys[0]!.lockedUntil = new Date(Date.now() - 1000);
    const resumed = await reconciliation.runOnce();
    assert.equal(resumed.skipped, undefined);

    db.idempotencyKeys[0]!.status = "succeeded";
    db.idempotencyKeys[0]!.lockedUntil = null;
    const released = await reconciliation.runOnce();
    assert.equal(released.skipped, undefined);
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("lease Premium: insercao concorrente cria uma unica execucao e falha de banco propaga", async () => {
  const db = buildFakeDb();
  const woovi = stubWoovi();
  try {
    const reconciliation = await loadReconciliation();
    const [first, second] = await Promise.all([reconciliation.runOnce(), reconciliation.runOnce()]);
    assert.equal([first, second].filter((summary) => summary.skipped === "locked").length, 1);
    assert.equal(db.idempotencyKeys.filter((row) => row.scope === "job_lease" && row.key === "battle_pass_premium_reconciliation").length, 1);

    const dbError = new Prisma.PrismaClientKnownRequestError("database unavailable", { code: "P1001", clientVersion: "test" });
    const restoreCreateMany = stubMethod(prisma.idempotencyKey, "createMany", (async () => { throw dbError; }) as any);
    try {
      await assert.rejects(reconciliation.runOnce(), (error: unknown) => error === dbError);
    } finally {
      restoreCreateMany();
    }
  } finally {
    woovi.restore();
    db.restore();
  }
});

test("backoff da reconciliacao cresce e tem teto", async () => {
  const { premiumReconcileBackoffMs } = await import("./battle-pass-premium-reconciliation.service.js");
  assert.equal(premiumReconcileBackoffMs(1), 5 * 60 * 1000);
  assert.equal(premiumReconcileBackoffMs(2), 10 * 60 * 1000);
  assert.equal(premiumReconcileBackoffMs(50), 6 * 60 * 60 * 1000);
});
