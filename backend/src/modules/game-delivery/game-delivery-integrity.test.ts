import assert from "node:assert/strict";
import test, { mock } from "node:test";

import type { GameDelivery } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gameDeliveryService } from "./game-delivery.service.js";
import { gfDatabaseService } from "./gf-database.service.js";

function replaceMethod(target: Record<string, unknown>, name: string, replacement: unknown) {
  const original = target[name];
  target[name] = replacement;
  return () => {
    target[name] = original;
  };
}

function creditDelivery(overrides: Partial<GameDelivery> = {}): GameDelivery {
  return {
    id: "10000000-0000-4000-8000-000000000001",
    userId: "10000000-0000-4000-8000-000000000002",
    type: "CREDIT_AP",
    status: "pending",
    idempotencyKey: "test-delivery-integrity",
    orderId: null,
    paymentId: null,
    rewardDeliveryId: null,
    rewardTierClaimId: null,
    rewardTierCode: null,
    gfAccountName: "player1",
    apAmount: 100,
    itemId: null,
    itemQuantity: null,
    point: 0,
    attempts: 0,
    maxAttempts: 5,
    lastError: null,
    createdAt: new Date(),
    updatedAt: new Date(),
    deliveredAt: null,
    lockedAt: null,
    ...overrides
  };
}

test("falha no site depois da escrita GF vira unknown e nunca reentrega automaticamente", async () => {
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const initial = creditDelivery();
  const locked = creditDelivery({ status: "processing", attempts: 1, lockedAt: new Date() });
  const unknown = creditDelivery({
    status: "unknown_external_outcome",
    attempts: 1,
    lastError: "Escrita no banco GF confirmada; falha posterior no site"
  });
  let current = initial;
  let lockCalls = 0;
  let updateCalls = 0;

  const restores = [
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUnique", async () => current),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUniqueOrThrow", async () => locked),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "updateMany", async () => ({
      count: lockCalls++ === 0 ? 1 : 0
    })),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "update", async () => {
      updateCalls += 1;
      if (updateCalls === 1) throw new Error("bookkeeping indisponivel");
      current = unknown;
      return unknown;
    }),
    replaceMethod(prisma.paymentAuditLog as unknown as Record<string, unknown>, "create", async () => ({}))
  ];
  const creditAp = mock.method(gfDatabaseService, "creditAp", async () => undefined);

  try {
    const first = await gameDeliveryService.processDeliveryById(initial.id);
    const replay = await gameDeliveryService.processDeliveryById(initial.id);

    assert.equal(first?.status, "unknown_external_outcome");
    assert.equal(replay?.status, "unknown_external_outcome");
    assert.equal(creditAp.mock.callCount(), 1);
    assert.match(first?.lastError ?? "", /escrita no banco GF confirmada/i);
  } finally {
    for (const restore of restores.reverse()) restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
    mock.restoreAll();
  }
});

test("falha da chamada GF antes do ACK vira unknown e nao failed retentavel", async () => {
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const initial = creditDelivery();
  const locked = creditDelivery({ status: "processing", attempts: 1, lockedAt: new Date() });
  const updates: Array<Record<string, unknown>> = [];

  const restores = [
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUnique", async () => initial),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUniqueOrThrow", async () => locked),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "updateMany", async () => ({ count: 1 })),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "update", async (args: any) => {
      updates.push(args.data);
      return creditDelivery({ ...locked, ...args.data });
    }),
    replaceMethod(prisma.paymentAuditLog as unknown as Record<string, unknown>, "create", async () => ({}))
  ];
  const creditAp = mock.method(gfDatabaseService, "creditAp", async () => {
    throw new Error("conexao caiu antes do ACK");
  });

  try {
    const result = await gameDeliveryService.processDeliveryById(initial.id);

    assert.equal(result?.status, "unknown_external_outcome");
    assert.equal(creditAp.mock.callCount(), 1);
    assert.equal(updates.some((data) => data.status === "failed"), false);
    assert.match(result?.lastError ?? "", /enviada sem confirmacao/i);
  } finally {
    for (const restore of restores.reverse()) restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
    mock.restoreAll();
  }
});

test("selecao da fila exclui attempts esgotados antes de aplicar o limite", async () => {
  let findArgs: any;
  const candidate = creditDelivery({ id: "10000000-0000-4000-8000-000000000003" });
  const restores = [
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "updateMany", async () => ({ count: 0 })),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findMany", async (args: any) => {
      findArgs = args;
      return [candidate];
    })
  ];
  const processDelivery = mock.method(gameDeliveryService, "processDeliveryById", async () => candidate);

  try {
    const result = await gameDeliveryService.processPendingDeliveries(20);
    assert.equal(result.length, 1);
    assert.equal(processDelivery.mock.callCount(), 1);
    assert.equal(processDelivery.mock.calls[0]?.arguments[0], candidate.id);
    assert.deepEqual(findArgs.where.attempts.lt, prisma.gameDelivery.fields.maxAttempts);
    assert.equal(findArgs.take, 20);
  } finally {
    for (const restore of restores.reverse()) restore();
    mock.restoreAll();
  }
});
