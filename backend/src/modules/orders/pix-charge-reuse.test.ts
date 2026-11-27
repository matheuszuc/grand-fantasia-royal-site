import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { prisma } from "../../database/prisma.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import { ordersService } from "./orders.service.js";

const expiresAt = new Date(Date.now() + 3_600_000);
const payment = { id: "payment-id", orderId: "order-id", userId: "user-id", provider: "woovi",
  providerPaymentId: "order-id", providerTxid: "tx-1", amountCents: 4500, currency: "BRL",
  status: "pending", createdAt: new Date(), pixCopyPaste: "stored-pix", qrCodeData: "stored-qr", expiresAt: null };
const order = { id: "order-id", userId: "user-id", orderNumber: "SU-TEST", packageCode: "coins",
  packageName: "Coins", amountCents: 4500, currency: "BRL", rewardType: "AP", rewardAmount: 5000,
  status: "pending_payment", createdAt: new Date(), expiresAt: null, payment };
const charge = { provider: "woovi" as const, providerPaymentId: "order-id", txid: "tx-1",
  providerTransactionId: "tx-1", locationId: null, status: "pending" as const, statusDetail: "ACTIVE",
  amountCents: 4500, currency: "BRL", externalReference: "order-id", pixCopiaECola: "live-pix",
  qrCodeImage: "live-qr", expiresAt, metadata: { correlationIDFromProvider: true } };

function replaceMethod(target: Record<string, unknown>, name: string, replacement: unknown) {
  const original = target[name];
  target[name] = replacement;
  return () => { target[name] = original; };
}

const reuse = () => (ordersService as unknown as { reuseExistingPixCharge: (
  userId: string, storePackage: { code: string; priceCents: number; currency: string }, pricing: object, requestInfo: object
) => Promise<any> }).reuseExistingPixCharge("user-id", { code: "coins", priceCents: 4500, currency: "BRL" }, {
  couponId: null, couponCode: null, discountPercent: null, originalAmountCents: null, discountCents: 0, amountCents: 4500, currency: "BRL"
}, {});

test("ACTIVE reutiliza pedido e Pix confirmado sem criar cobranca", async () => {
  let audit: any;
  const restores = [
    replaceMethod(prisma.order as unknown as Record<string, unknown>, "findMany", async () => [order]),
    replaceMethod(prisma as unknown as Record<string, unknown>, "$transaction", async (callback: any) => callback({
      $queryRaw: async () => [],
      payment: { update: async ({ data }: any) => ({ ...payment, ...data }) },
      order: { findUniqueOrThrow: async () => order, update: async ({ data }: any) => ({ ...order, ...data }) },
      paymentAuditLog: { create: async ({ data }: any) => { audit = data; return data; } }
    }))
  ];
  const enabled = mock.method(wooviPixService, "isEnabled", () => true);
  const get = mock.method(wooviPixService, "getPixCharge", async () => charge);
  const create = mock.method(wooviPixService, "createPixCharge", async () => { throw new Error("nao criar"); });
  try {
    const result = await reuse();
    assert.equal(result.body.reusedExistingCharge, true);
    assert.equal(result.body.order.id, order.id);
    assert.equal(result.body.pix.pixCopiaECola, "live-pix");
    assert.equal(result.body.order.expiresAt, expiresAt.toISOString());
    assert.equal(create.mock.callCount(), 0);
    assert.equal(get.mock.callCount(), 1);
    assert.equal(audit.eventType, "ORDER_EXISTING_PIX_REUSED");
    assert.doesNotMatch(JSON.stringify(audit.metadata), /live-pix|live-qr/);
  } finally { create.mock.restore(); get.mock.restore(); enabled.mock.restore(); restores.reverse().forEach(restore => restore()); }
});

test("status Woovi desconhecido bloqueia segunda cobranca", async () => {
  const restore = replaceMethod(prisma.order as unknown as Record<string, unknown>, "findMany", async () => [order]);
  const enabled = mock.method(wooviPixService, "isEnabled", () => true);
  const get = mock.method(wooviPixService, "getPixCharge", async () => ({ ...charge, status: "unknown" as const }));
  try {
    await assert.rejects(reuse(), (error: { statusCode?: number }) => error.statusCode === 503);
  } finally { get.mock.restore(); enabled.mock.restore(); restore(); }
});

test("EXPIRED confirmado encerra estado local e libera novo pedido", async () => {
  const statuses: string[] = [];
  const restores = [
    replaceMethod(prisma.order as unknown as Record<string, unknown>, "findMany", async () => [order]),
    replaceMethod(prisma as unknown as Record<string, unknown>, "$transaction", async (callback: any) => callback({
      payment: { updateMany: async ({ data }: any) => { statuses.push(data.status); return { count: 1 }; } },
      order: { updateMany: async ({ data }: any) => { statuses.push(data.status); return { count: 1 }; } },
      couponRedemption: { updateMany: async ({ data }: any) => { statuses.push(`coupon:${data.status}`); return { count: 0 }; } }
    }))
  ];
  const enabled = mock.method(wooviPixService, "isEnabled", () => true);
  const get = mock.method(wooviPixService, "getPixCharge", async () => ({ ...charge, status: "expired" as const, statusDetail: "EXPIRED" }));
  try {
    assert.equal(await reuse(), null);
    // Fecha pagamento e pedido e libera uma eventual reserva de cupom na mesma transacao.
    assert.deepEqual(statuses, ["expired", "expired", "coupon:released"]);
  } finally { get.mock.restore(); enabled.mock.restore(); restores.reverse().forEach(restore => restore()); }
});

for (const [orderStatus, paymentStatus] of [["paid", "approved"], ["approved_held", "approved_held"]]) {
  test(`ACTIVE atrasado preserva pedido ${orderStatus} confirmado durante a consulta`, async (t) => {
    t.after(replaceMethod(prisma.order as unknown as Record<string, unknown>, "findMany", async () => [order]));
    t.after(replaceMethod(prisma as unknown as Record<string, unknown>, "$transaction", async (callback: any) => callback({
      $queryRaw: async () => [],
      order: { findUniqueOrThrow: async () => ({ ...order, status: orderStatus, payment: { ...payment, status: paymentStatus } }) }
    })));
    t.mock.method(wooviPixService, "isEnabled", () => true);
    t.mock.method(wooviPixService, "getPixCharge", async () => charge);

    const result = await reuse();
    assert.equal(result.body.order.status, orderStatus);
    assert.equal(result.body.payment.status, paymentStatus);
    assert.equal(result.body.pix.pixCopiaECola, null);
    assert.equal(result.body.pix.qrCodeImage, null);
  });
}
