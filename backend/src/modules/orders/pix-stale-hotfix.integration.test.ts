import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { mock } from "node:test";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { WooviHttpClient } from "../payments/providers/woovi/woovi-http-client.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import type { CreatePixChargeInput, NormalizedPaymentStatus, PixCharge } from "../payments/payment-provider.types.js";
import { OrdersService, ordersService } from "./orders.service.js";

type RemoteStatus = "expired" | "cancelled" | "failed" | "pending" | "approved" | "unknown" | "timeout" | "hang";

function charge(orderId: string, txid: string, amountCents: number, status: RemoteStatus): PixCharge {
  return {
    provider: "woovi", providerPaymentId: orderId, providerTransactionId: txid, txid,
    locationId: null, status: status as NormalizedPaymentStatus,
    statusDetail: status === "approved" ? "COMPLETED" : status === "pending" ? "ACTIVE" : status.toUpperCase(),
    amountCents, currency: "BRL", externalReference: orderId,
    pixCopiaECola: status === "pending" ? "pix-code" : null,
    qrCodeImage: null, expiresAt: new Date(Date.now() + 3_600_000),
    metadata: { correlationIDFromProvider: true }
  };
}

async function scenario(statuses: RemoteStatus[], options: { concurrent?: number; delayMs?: number; budgetMs?: number; directReuse?: boolean } = {}) {
  const storePackage = await prisma.storePackage.findFirstOrThrow({ where: { code: "royal_coin_1600", isActive: true } });
  const email = `pix-stale-${randomUUID()}@example.test`;
  const user = await prisma.user.create({ data: {
    name: "Pix Stale Test", email, emailNormalized: email, passwordHash: "test-only",
    status: "active", emailVerifiedAt: new Date()
  } });
  const historical = new Map<string, { status: RemoteStatus; txid: string }>();
  const service = options.budgetMs === undefined ? ordersService : new OrdersService(options.budgetMs);
  const historicalIds: string[] = [];
  for (const [index, status] of statuses.entries()) {
    const order = await prisma.order.create({ data: {
      userId: user.id, orderNumber: `SU-STALE-${randomUUID()}`,
      status: "pending_payment", packageCode: storePackage.code, packageName: storePackage.name,
      amountCents: storePackage.priceCents, currency: "BRL", rewardType: "AP",
      rewardAmount: storePackage.upAmount, expiresAt: new Date(Date.now() - 60_000),
      createdAt: new Date(Date.now() - (statuses.length - index) * 60_000)
    } });
    const txid = `stale-${randomUUID()}`;
    const payment = await prisma.payment.create({ data: {
      orderId: order.id, userId: user.id, status: "pending", provider: "woovi",
      providerPaymentId: order.id, providerTxid: txid, amountCents: storePackage.priceCents,
      currency: "BRL", expiresAt: new Date(Date.now() - 60_000)
    } });
    await prisma.order.update({ where: { id: order.id }, data: { paymentId: payment.id } });
    historical.set(order.id, { status, txid });
    historicalIds.push(order.id);
  }

  let inflight = 0;
  let maxInflight = 0;
  const observedTimeouts: number[] = [];
  let timeoutFetchCalls = 0;
  const timeoutClient = new WooviHttpClient(
    { appId: "test-only", baseUrl: "https://api.woovi.com", timeoutMs: 1000 },
    (async (_input, init) => {
      timeoutFetchCalls++;
      return new Promise<Response>((_resolve, reject) => {
        init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
      });
    }) as typeof fetch
  );
  const auth = mock.method(authService, "getCurrentUser", async () => user);
  const verified = mock.method(authService, "requireVerifiedUser", async () => {});
  const enabled = mock.method(wooviPixService, "isEnabled", () => true);
  const created = mock.method(wooviPixService, "createPixCharge", async (input: CreatePixChargeInput) => {
    const txid = `new-${randomUUID()}`;
    historical.set(input.orderId, { status: "pending", txid });
    return charge(input.orderId, txid, input.amountCents, "pending");
  });
  const queried = mock.method(wooviPixService, "getPixCharge", async ({ providerPaymentId, timeoutMs }: { providerPaymentId?: string | null; timeoutMs?: number }) => {
    const id = providerPaymentId!;
    if (timeoutMs !== undefined) observedTimeouts.push(timeoutMs);
    const old = historical.get(id);
    inflight++;
    maxInflight = Math.max(maxInflight, inflight);
    try {
      if (options.delayMs) await new Promise(resolve => setTimeout(resolve, options.delayMs));
      if (old?.status === "timeout") {
        return timeoutClient.request<PixCharge>(`api/v1/charge/${id}`, { retrySafe: true });
      }
      if (old?.status === "hang") return new Promise<PixCharge>(() => {});
      return charge(id, old?.txid ?? "new", storePackage.priceCents, old?.status ?? "pending");
    } finally { inflight--; }
  });
  const approved = mock.method(service, "approvePaymentFromVerifiedWebhook", async (input: { paymentId: string }) => {
    const payment = await prisma.payment.update({ where: { id: input.paymentId }, data: { status: "approved", approvedAt: new Date() } });
    await prisma.order.update({ where: { id: payment.orderId }, data: { status: "paid", paidAt: new Date() } });
    return { alreadyApproved: false };
  });
  const run = () => options.directReuse
    ? (service as unknown as { reuseExistingPixCharge: (
      userId: string, selectedPackage: { code: string; priceCents: number; currency: string }, pricing: object, requestInfo: object
    ) => Promise<any> }).reuseExistingPixCharge(user.id, storePackage, {
      couponId: null, couponCode: null, discountPercent: null, originalAmountCents: null,
      discountCents: 0, amountCents: storePackage.priceCents, currency: storePackage.currency
    }, {})
    : service.createOrder({ packageCode: storePackage.code }, {}, `pix-stale:${randomUUID()}`);
  try {
    const startedAt = Date.now();
    const results = await Promise.allSettled(Array.from({ length: options.concurrent ?? 1 }, run));
    const elapsedMs = Date.now() - startedAt;
    const refreshed = await prisma.order.findMany({ where: { userId: user.id }, include: { payment: true } });
    return { results, refreshed, historicalIds, createdCount: created.mock.callCount(),
      queriedCount: queried.mock.callCount(), maxInflight, elapsedMs, timeoutFetchCalls, observedTimeouts };
  } finally {
    approved.mock.restore(); queried.mock.restore(); created.mock.restore();
    enabled.mock.restore(); verified.mock.restore(); auth.mock.restore();
    await prisma.order.updateMany({ where: { userId: user.id }, data: { paymentId: null } });
    await prisma.paymentAuditLog.deleteMany({ where: { userId: user.id } });
    await prisma.payment.deleteMany({ where: { userId: user.id } });
    await prisma.order.deleteMany({ where: { userId: user.id } });
    await prisma.idempotencyKey.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
}

test("oito Pix stale EXPIRED são reconciliados em uma compra e geram só um Pix novo", async () => {
  const result = await scenario(Array(8).fill("expired"));
  assert.equal(result.results[0]?.status, "fulfilled");
  assert.equal(result.createdCount, 1);
  assert.equal(result.queriedCount, 8);
  assert.equal(result.refreshed.filter(order => result.historicalIds.includes(order.id) && order.status === "expired" && order.payment?.status === "expired").length, 8);
  assert.equal(result.refreshed.length, 9);
  assert.ok(result.maxInflight <= 2);
});

test("EXPIRED, CANCELLED e FAILED confirmados são encerrados antes do novo Pix", async () => {
  const result = await scenario(["expired", "cancelled", "failed"]);
  assert.equal(result.createdCount, 1);
  for (const [index, status] of ["expired", "cancelled", "failed"].entries()) {
    const old = result.refreshed.find(order => order.id === result.historicalIds[index]);
    assert.equal(old?.status, status);
    assert.equal(old.payment?.status, status);
  }
});

test("vários EXPIRED antes de ACTIVE reutilizam o Pix ativo", async () => {
  const result = await scenario(["pending", ...Array(8).fill("expired")]);
  assert.equal(result.results[0]?.status, "fulfilled");
  assert.equal(result.createdCount, 0);
  assert.equal(result.refreshed.filter(order => order.status === "expired").length, 8);
  assert.equal(result.refreshed.length, 9);
  if (result.results[0]?.status === "fulfilled") assert.equal(result.results[0].value.body.reusedExistingCharge, true);
});

test("vários EXPIRED antes de COMPLETED reconciliam o pagamento sem criar Pix", async () => {
  const result = await scenario(["approved", ...Array(8).fill("expired")]);
  assert.equal(result.results[0]?.status, "fulfilled");
  assert.equal(result.createdCount, 0);
  assert.equal(result.refreshed.filter(order => order.status === "expired").length, 8);
  assert.equal(result.refreshed.find(order => order.id === result.historicalIds[0])?.payment?.status, "approved");
});

for (const status of ["unknown", "timeout"] as const) {
  test(`vários EXPIRED antes de ${status} falham fechados sem duplicar Pix`, async () => {
    const result = await scenario([status, ...Array(8).fill("expired")]);
    assert.equal(result.results[0]?.status, "rejected");
    if (result.results[0]?.status === "rejected") {
      assert.equal((result.results[0].reason as AppError).code, "PIX_STATUS_UNAVAILABLE");
    }
    assert.equal(result.createdCount, 0);
    assert.equal(result.refreshed.filter(order => order.status === "expired").length, 8);
    if (status === "timeout") assert.equal(result.timeoutFetchCalls, 2);
  });
}

test("erro em um candidato não impede encerrar outro EXPIRED já confirmado no mesmo lote", async () => {
  const result = await scenario(["expired", "unknown", "expired"]);
  assert.equal(result.results[0]?.status, "rejected");
  assert.equal(result.createdCount, 0);
  assert.equal(result.refreshed.filter(order => order.status === "expired" && order.payment?.status === "expired").length, 2);
});

test("prazo curto encerra a espera do lote em andamento sem criar Pix", async () => {
  const budgetMs = 400;
  const result = await scenario(["hang", "hang", "expired"], { budgetMs, delayMs: 50, directReuse: true });
  assert.equal(result.results[0]?.status, "rejected");
  if (result.results[0]?.status === "rejected") {
    assert.equal((result.results[0].reason as AppError).code, "PIX_STATUS_UNAVAILABLE");
  }
  assert.equal(result.createdCount, 0);
  assert.equal(result.queriedCount, 3);
  assert.equal(result.refreshed.filter(order => order.status === "expired" && order.payment?.status === "expired").length, 1);
  assert.ok(result.observedTimeouts[1]! < result.observedTimeouts[0]!);
  assert.ok(result.elapsedMs < budgetMs + 250, `elapsed: ${result.elapsedMs}ms`);
});

test("oito consultas lentas permanecem abaixo do timeout HTTP de 35 segundos", async () => {
  const result = await scenario(Array(8).fill("expired"), { delayMs: 500 });
  assert.equal(result.createdCount, 1);
  assert.ok(result.elapsedMs < 3_800, `elapsed: ${result.elapsedMs}ms`);
  assert.equal(result.maxInflight, 2);
});

test("vinte compras concorrentes com oito Pix stale ainda criam no máximo um Pix novo", async () => {
  const result = await scenario(Array(8).fill("expired"), { concurrent: 20 });
  assert.equal(result.results.filter(item => item.status === "fulfilled").length, 20);
  assert.equal(result.createdCount, 1);
  assert.equal(result.refreshed.length, 9);
  assert.equal(result.refreshed.filter(order => order.status === "expired").length, 8);
});
