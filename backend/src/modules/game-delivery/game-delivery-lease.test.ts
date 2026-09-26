import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gameDeliveryService } from "./game-delivery.service.js";

test("lease expirado vira resultado externo desconhecido e nunca e retentado as cegas", async () => {
  const originalUpdateMany = prisma.gameDelivery.updateMany;
  const originalFindMany = prisma.gameDelivery.findMany;
  const originalAuditUpdateMany = prisma.manualRechargeAudit.updateMany;
  const previousLease = env.GAME_DELIVERY_LEASE_MINUTES;
  const updates: Array<Record<string, unknown>> = [];

  env.GAME_DELIVERY_LEASE_MINUTES = 5;
  prisma.gameDelivery.updateMany = (async (args: { data: Record<string, unknown> }) => {
    updates.push(args.data);
    return { count: 1 };
  }) as unknown as typeof prisma.gameDelivery.updateMany;
  prisma.gameDelivery.findMany = (async () => []) as typeof prisma.gameDelivery.findMany;
  prisma.manualRechargeAudit.updateMany = (async () => ({ count: 1 })) as typeof prisma.manualRechargeAudit.updateMany;
  const processDelivery = mock.method(gameDeliveryService, "processDeliveryById", async () => null);

  try {
    const result = await gameDeliveryService.processPendingDeliveries();
    assert.deepEqual(result, []);
    assert.equal(processDelivery.mock.callCount(), 0);
    assert.equal(updates[0]?.status, "unknown_external_outcome");
    assert.match(String(updates[0]?.lastError), /reconciliacao manual/i);
  } finally {
    env.GAME_DELIVERY_LEASE_MINUTES = previousLease;
    prisma.gameDelivery.updateMany = originalUpdateMany;
    prisma.gameDelivery.findMany = originalFindMany;
    prisma.manualRechargeAudit.updateMany = originalAuditUpdateMany;
    mock.restoreAll();
  }
});
