import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { prisma } from "../../database/prisma.js";
import { env } from "../../config/env.js";
import { interWebhookService } from "./inter-webhook.service.js";
import { interPixService } from "./providers/inter/inter-pix.service.js";

test("falha transitoria marca webhook como failed e a reentrega pode recuperar a chave", async () => {
  const originalCreate = prisma.idempotencyKey.create;
  const originalUpdateMany = prisma.idempotencyKey.updateMany;
  const originalPaymentFind = prisma.payment.findFirst;
  let createCalls = 0;
  const updates: Array<Record<string, unknown>> = [];

  prisma.idempotencyKey.create = (async () => {
    createCalls += 1;
    if (createCalls === 2) throw { code: "P2002" };
    return {} as never;
  }) as unknown as typeof prisma.idempotencyKey.create;
  prisma.idempotencyKey.updateMany = (async (args: { data: Record<string, unknown> }) => {
    updates.push(args.data);
    return { count: 1 };
  }) as unknown as typeof prisma.idempotencyKey.updateMany;
  prisma.payment.findFirst = (async () => ({
    id: "00000000-0000-0000-0000-000000000001",
    amountCents: 1000,
    currency: "BRL"
  })) as typeof prisma.payment.findFirst;
  mock.method(interPixService, "getPixCharge", async () => {
    throw new Error("timeout transitorio");
  });

  const event = [{ txid: "A".repeat(26), endToEndId: "event-1" }];
  try {
    await assert.rejects(() => interWebhookService.handle(event, env.INTER_WEBHOOK_SECRET));
    assert.equal(updates.some((data) => data.status === "failed"), true);

    await assert.rejects(() => interWebhookService.handle(event, env.INTER_WEBHOOK_SECRET));
    assert.equal(updates.some((data) => data.status === "processing"), true);
  } finally {
    prisma.idempotencyKey.create = originalCreate;
    prisma.idempotencyKey.updateMany = originalUpdateMany;
    prisma.payment.findFirst = originalPaymentFind;
    mock.restoreAll();
  }
});
