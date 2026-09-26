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

  const restores = [
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUnique", async () => current),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUniqueOrThrow", async () => current.status === "pending" ? locked : current),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "updateMany", async (args: any) => {
      if (args.data.status === "processing") {
        if (current.status !== "pending") return { count: 0 };
        current = locked;
        return { count: 1 };
      }
      if (args.data.status === "delivered") throw new Error("bookkeeping indisponivel");
      current = unknown;
      return { count: 1 };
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

test("falha pre-dispatch nao reabre entrega protegida por estorno concorrente", async () => {
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const paymentId = "10000000-0000-4000-8000-000000000010";
  const initial = creditDelivery({ paymentId });
  const processing = creditDelivery({ ...initial, status: "processing", attempts: 1, lockedAt: new Date() });
  const protectedByRefund = creditDelivery({
    ...processing,
    status: "unknown_external_outcome",
    lockedAt: null,
    lastError: "Estorno confirmado durante processamento; reconciliacao manual obrigatoria."
  });
  let current = initial;
  let transitionCount = 0;
  const statusesWritten: string[] = [];
  const restores = [
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUnique", async () => current),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUniqueOrThrow", async () => current),
    replaceMethod(prisma.payment as unknown as Record<string, unknown>, "findUnique", async () => ({ status: "refunded" })),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "updateMany", async (args: any) => {
      transitionCount += 1;
      statusesWritten.push(args.data.status);
      if (transitionCount === 1) {
        current = processing;
        return { count: 1 };
      }
      current = protectedByRefund;
      return { count: 0 };
    })
  ];
  const creditAp = mock.method(gfDatabaseService, "creditAp", async () => undefined);

  try {
    const result = await gameDeliveryService.processDeliveryById(initial.id);
    assert.equal(result?.status, "unknown_external_outcome");
    assert.deepEqual(statusesWritten, ["processing", "failed"]);
    assert.equal(current.status, "unknown_external_outcome");
    assert.equal(creditAp.mock.callCount(), 0, "pagamento estornado deve bloquear o despacho GF");
  } finally {
    for (const restore of restores.reverse()) restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
    mock.restoreAll();
  }
});

test("worker desabilitado preserva estado protegido por estorno", async () => {
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = false;
  const protectedByRefund = creditDelivery({ status: "skipped" });
  let updateWhere: any;
  const restores = [
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUnique", async () => protectedByRefund),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "updateMany", async (args: any) => {
      updateWhere = args.where;
      return { count: 0 };
    }),
    replaceMethod(prisma.paymentAuditLog as unknown as Record<string, unknown>, "create", async () => ({}))
  ];

  try {
    const result = await gameDeliveryService.processDeliveryById(protectedByRefund.id);
    assert.equal(result?.status, "skipped");
    assert.deepEqual(updateWhere.status.in, ["pending", "failed"]);
  } finally {
    for (const restore of restores.reverse()) restore();
    env.GAME_DELIVERY_ENABLED = previousEnabled;
  }
});

test("confirmacao do worker nao sobrescreve estorno concorrente depois do despacho", async () => {
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  const paymentId = "10000000-0000-4000-8000-000000000011";
  const initial = creditDelivery({ paymentId });
  const processing = creditDelivery({ ...initial, status: "processing", attempts: 1, lockedAt: new Date() });
  const protectedByRefund = creditDelivery({
    ...processing,
    status: "unknown_external_outcome",
    lockedAt: null,
    lastError: "Estorno confirmado durante processamento; reconciliacao manual obrigatoria."
  });
  let current = initial;
  const statusesWritten: string[] = [];
  const restores = [
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUnique", async () => current),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUniqueOrThrow", async () => current),
    replaceMethod(prisma.payment as unknown as Record<string, unknown>, "findUnique", async () => ({ status: "approved" })),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "updateMany", async (args: any) => {
      statusesWritten.push(args.data.status);
      if (args.data.status === "processing" && current.status === "pending") {
        current = processing;
        return { count: 1 };
      }
      return { count: 0 };
    })
  ];
  const creditAp = mock.method(gfDatabaseService, "creditAp", async () => {
    current = protectedByRefund;
  });

  try {
    const result = await gameDeliveryService.processDeliveryById(initial.id);
    assert.equal(result?.status, "unknown_external_outcome");
    assert.deepEqual(statusesWritten, ["processing", "delivered"]);
    assert.equal(creditAp.mock.callCount(), 1);
    assert.equal(current.status, "unknown_external_outcome");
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
  let current = initial;
  const updates: Array<Record<string, unknown>> = [];

  const restores = [
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUnique", async () => current),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "findUniqueOrThrow", async () => current.status === "pending" ? locked : current),
    replaceMethod(prisma.gameDelivery as unknown as Record<string, unknown>, "updateMany", async (args: any) => {
      updates.push(args.data);
      current = creditDelivery({ ...locked, ...args.data });
      return { count: 1 };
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
    replaceMethod(prisma.manualRechargeAudit as unknown as Record<string, unknown>, "updateMany", async () => ({ count: 0 })),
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
