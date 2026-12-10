import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { ordersService } from "./orders.service.js";

function replaceMethod(target: Record<string, unknown>, name: string, replacement: unknown) {
  const original = target[name];
  target[name] = replacement;
  return () => { target[name] = original; };
}

test("estorno marca pagamento e pedido, bloqueia entrega pendente e exige reconciliacao da entregue", async () => {
  const paymentUpdates: any[] = [];
  const orderUpdates: any[] = [];
  const gameUpdates: any[] = [];
  const rewardUpdates: any[] = [];
  const audits: any[] = [];
  const tx = {
    $queryRaw: async () => [],
    payment: {
      findUnique: async () => ({
        id: "22222222-2222-4222-8222-222222222222",
        orderId: "11111111-1111-4111-8111-111111111111",
        userId: "33333333-3333-4333-8333-333333333333",
        status: "approved",
        order: {
          id: "11111111-1111-4111-8111-111111111111",
          status: "paid",
          rewardType: "ROYAL_COIN",
          paidAt: new Date()
        },
        gameDeliveries: [{ status: "pending" }, { status: "delivered" }],
        rewardDeliveries: [{ status: "pending" }],
        walletTransactions: []
      }),
      update: async (args: any) => { paymentUpdates.push(args); return {}; }
    },
    order: { update: async (args: any) => { orderUpdates.push(args); return {}; } },
    gameDelivery: { updateMany: async (args: any) => { gameUpdates.push(args); return { count: 1 }; } },
    rewardDelivery: { updateMany: async (args: any) => { rewardUpdates.push(args); return { count: 1 }; } },
    paymentAuditLog: { create: async (args: any) => { audits.push(args); return {}; } }
  };
  const restore = replaceMethod(
    prisma as unknown as Record<string, unknown>,
    "$transaction",
    async (callback: any) => callback(tx)
  );

  try {
    const result = await ordersService.reversePaymentFromVerifiedWebhook({
      paymentId: "22222222-2222-4222-8222-222222222222",
      kind: "refund",
      providerEventId: "D-refund-1",
      rawProviderStatus: "PIX_TRANSACTION_REFUND_SENT_CONFIRMED",
      providerPayloadHash: "payload-hash"
    });

    assert.equal(result.targetStatus, "refunded");
    assert.equal(result.requiresManualReconciliation, true);
    assert.equal(paymentUpdates[0].data.status, "refunded");
    assert.equal(orderUpdates[0].data.status, "refunded");
    assert.equal(gameUpdates[0].data.status, "skipped");
    assert.deepEqual(gameUpdates[0].where.status.in, ["pending", "failed"]);
    assert.equal(rewardUpdates[0].data.status, "cancelled");
    assert.equal(audits[0].data.reason, "manual_reconciliation_required");
  } finally {
    restore();
  }
});

test("pagamento aprovado de usuario bloqueado fica retido sem criar entrega", async () => {
  const paymentUpdates: any[] = [];
  const orderUpdates: any[] = [];
  const audits: any[] = [];
  const tx = {
    $queryRaw: async () => [],
    payment: {
      findUnique: async () => ({
        id: "22222222-2222-4222-8222-222222222222",
        orderId: "11111111-1111-4111-8111-111111111111",
        userId: "33333333-3333-4333-8333-333333333333",
        status: "pending",
        providerPaymentId: null,
        providerEventId: null,
        rawProviderStatus: null,
        providerPayloadHash: null,
        order: { id: "11111111-1111-4111-8111-111111111111", status: "pending_payment" }
      }),
      update: async (args: any) => { paymentUpdates.push(args); return args.data; }
    },
    order: { update: async (args: any) => { orderUpdates.push(args); return args.data; } },
    user: { findUnique: async () => ({ id: "33333333-3333-4333-8333-333333333333", status: "suspended", emailVerifiedAt: new Date() }) },
    // Trava de credito manual dentro da transacao: sem conta vinculada, sem candidatos.
    gameAccount: { findFirst: async () => null },
    paymentAuditLog: { create: async (args: any) => { audits.push(args); return {}; } }
  };
  const restore = replaceMethod(prisma as unknown as Record<string, unknown>, "$transaction", async (callback: any) => callback(tx));
  try {
    const result = await ordersService.approvePaymentFromVerifiedWebhook({ paymentId: "22222222-2222-4222-8222-222222222222" });
    assert.equal("held" in result && result.held, true);
    assert.equal(paymentUpdates[0].data.status, "approved_held");
    assert.equal(orderUpdates[0].data.status, "approved_held");
    assert.equal(audits[0].data.eventType, "PAYMENT_APPROVED_HELD");
  } finally { restore(); }
});
