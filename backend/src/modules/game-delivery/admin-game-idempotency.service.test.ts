import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { AdminGameIdempotencyService } from "./admin-game-idempotency.service.js";

function replaceMethod(target: Record<string, unknown>, name: string, replacement: unknown) {
  const original = target[name];
  target[name] = replacement;
  return () => { target[name] = original; };
}

test("resultado externo desconhecido exige reconciliacao e so not_applied libera retry", async () => {
  const updates: any[] = [];
  const restoreUpdate = replaceMethod(prisma.idempotencyKey as unknown as Record<string, unknown>, "updateMany", async (args: any) => {
    updates.push(args);
    return { count: 1 };
  });
  const service = new AdminGameIdempotencyService();
  try {
    await service.markUnknownExternalOutcome("00000000-0000-4000-8000-000000000001", "timeout");
    assert.equal(updates[0].where.status, "processing");
    assert.equal(updates[0].data.status, "unknown_external_outcome");
    const reconciled = await service.reconcile("00000000-0000-4000-8000-000000000001", "not_applied");
    assert.equal(reconciled.retryAllowed, true);
    assert.equal(updates[1].where.status, "unknown_external_outcome");
    assert.equal(updates[1].data.status, "manual_retry_allowed");
  } finally { restoreUpdate(); }
});
