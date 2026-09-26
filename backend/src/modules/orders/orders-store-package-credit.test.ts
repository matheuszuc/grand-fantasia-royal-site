import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { mock } from "node:test";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { authService } from "../auth/auth.service.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import type { CreatePixChargeInput } from "../payments/payment-provider.types.js";
import { ordersService } from "./orders.service.js";

test("compra de pacote com bonus credita o coinAmount TOTAL (base + bonus), nao o valor base isolado", async () => {
  const packageCode = "royal_coin_1600";
  const storePackage = await prisma.storePackage.findFirstOrThrow({
    where: { code: packageCode, isActive: true }
  });

  assert.equal(storePackage.upAmount, 1600);
  assert.equal(storePackage.bonusAmount, 100);
  assert.notEqual(storePackage.upAmount, storePackage.upAmount - storePackage.bonusAmount);

  const user = await prisma.user.create({
    data: {
      id: randomUUID(),
      name: "Teste Credito Royal Coin",
      email: `teste-credito-${randomUUID()}@example.com`,
      emailNormalized: `teste-credito-${randomUUID()}@example.com`,
      passwordHash: "hash",
      status: "active",
      emailVerifiedAt: new Date()
    }
  });

  const getCurrentUser = mock.method(authService, "getCurrentUser", async () => user);
  const requireVerifiedUser = mock.method(authService, "requireVerifiedUser", async () => {});
  const createPixCharge = mock.method(wooviPixService, "createPixCharge", async () => ({
    provider: "woovi" as const,
    providerPaymentId: `test-provider-${randomUUID()}`,
    providerTransactionId: null,
    txid: randomUUID().replace(/-/g, "").slice(0, 35),
    locationId: null,
    status: "pending" as const,
    statusDetail: null,
    amountCents: storePackage.priceCents,
    currency: "BRL",
    externalReference: null,
    pixCopiaECola: "00020126...",
    qrCodeImage: null,
    expiresAt: null
  }));

  try {
    const result = await ordersService.createOrder(
      { packageCode },
      {},
      `test-credit-${randomUUID()}`,
      { requestId: randomUUID() }
    );

    assert.equal(result.statusCode, 201);
    assert.equal(result.body.order.rewardAmount, storePackage.upAmount);
    assert.equal(result.body.order.rewardAmount, 1600);

    const persisted = await prisma.order.findUniqueOrThrow({
      where: { id: result.body.order.id }
    });

    assert.equal(persisted.rewardAmount, 1600);
    assert.equal(
      (persisted.metadata as Record<string, unknown>).revenueSource,
      "ROYAL_COIN",
      "pedido de Royal Coin deve gravar revenueSource explicitamente para aparecer nos relatorios financeiros"
    );
  } finally {
    getCurrentUser.mock.restore();
    requireVerifiedUser.mock.restore();
    createPixCharge.mock.restore();
    await prisma.order.updateMany({ where: { userId: user.id }, data: { paymentId: null } });
    await prisma.paymentAuditLog.deleteMany({ where: { userId: user.id } });
    await prisma.payment.deleteMany({ where: { userId: user.id } });
    await prisma.order.deleteMany({ where: { userId: user.id } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});

test("vinte compras simultaneas do mesmo pacote criam uma unica cobranca Pix", async () => {
  const storePackage = await prisma.storePackage.findFirstOrThrow({ where: { code: "royal_coin_1600", isActive: true } });
  const email = `pix-reuse-${randomUUID()}@example.test`;
  const user = await prisma.user.create({ data: { name: "Teste Pix", email, emailNormalized: email,
    passwordHash: "test-only", status: "active", emailVerifiedAt: new Date() } });
  const auth = mock.method(authService, "getCurrentUser", async () => user);
  const verified = mock.method(authService, "requireVerifiedUser", async () => {});
  const enabled = mock.method(wooviPixService, "isEnabled", () => true);
  const created = mock.method(wooviPixService, "createPixCharge", async (input: CreatePixChargeInput) => ({
    provider: "woovi" as const, providerPaymentId: input.orderId, providerTransactionId: "pix-test-tx",
    txid: "pix-test-tx", locationId: null, status: "pending" as const, statusDetail: "ACTIVE",
    amountCents: input.amountCents, currency: "BRL", externalReference: input.orderId,
    pixCopiaECola: "pix-test-code", qrCodeImage: "pix-test-qr", expiresAt: new Date(Date.now() + 3600_000),
    metadata: { correlationIDFromProvider: true }
  }));
  const queried = mock.method(wooviPixService, "getPixCharge", async ({ providerPaymentId }: { providerPaymentId?: string | null }) => ({
    provider: "woovi" as const, providerPaymentId: providerPaymentId!, providerTransactionId: "pix-test-tx",
    txid: "pix-test-tx", locationId: null, status: "pending" as const, statusDetail: "ACTIVE",
    amountCents: storePackage.priceCents, currency: "BRL", externalReference: providerPaymentId!,
    pixCopiaECola: "pix-test-code", qrCodeImage: "pix-test-qr", expiresAt: new Date(Date.now() + 3600_000),
    metadata: { correlationIDFromProvider: true }
  }));
  try {
    const results = await Promise.all(Array.from({ length: 20 }, () => ordersService.createOrder(
      { packageCode: storePackage.code }, {}, `pix-reuse:${randomUUID()}`
    )));
    assert.equal(created.mock.callCount(), 1);
    assert.equal(queried.mock.callCount(), 19);
    assert.equal(await prisma.order.count({ where: { userId: user.id } }), 1);
    assert.equal(await prisma.payment.count({ where: { userId: user.id } }), 1);
    assert.equal(results.filter(result => result.body.reusedExistingCharge).length, 19);
    assert.equal(new Set(results.map(result => result.body.order.id)).size, 1);
    const order = await prisma.order.findFirstOrThrow({ where: { userId: user.id }, include: { payment: true } });
    assert.equal(order.expiresAt?.getTime(), order.payment?.expiresAt?.getTime());
  } finally {
    queried.mock.restore(); created.mock.restore(); enabled.mock.restore(); verified.mock.restore(); auth.mock.restore();
    await prisma.order.updateMany({ where: { userId: user.id }, data: { paymentId: null } });
    await prisma.paymentAuditLog.deleteMany({ where: { userId: user.id } });
    await prisma.payment.deleteMany({ where: { userId: user.id } });
    await prisma.order.deleteMany({ where: { userId: user.id } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});
