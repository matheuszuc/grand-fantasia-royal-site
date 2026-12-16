import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import test, { mock } from "node:test";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { createOrderSchema } from "../orders/orders.schemas.js";
import { ordersService } from "../orders/orders.service.js";
import type { CreatePixChargeInput, NormalizedPaymentStatus, PixCharge } from "../payments/payment-provider.types.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import { WooviWebhookService } from "../payments/woovi-webhook.service.js";
import { computeCouponDiscount, couponsService } from "./coupons.service.js";

// Integracao com PostgreSQL REAL (backend/.env.test): cupom de desconto da loja de
// Royal Coin. Woovi, autenticacao e entrega no GF sao simulados; o banco nao.

const PRICE_CENTS = 1999; // 10% = 199,9 -> desconto 199 (floor) -> final 1800
const RC_AMOUNT = 2200; // inclui bonus: entregue integral mesmo com desconto

type Remote = { status: NormalizedPaymentStatus; statusDetail: string; txid: string; amountCents: number };

function pixCharge(orderId: string, remote: Remote): PixCharge {
  return {
    provider: "woovi", providerPaymentId: orderId, providerTransactionId: remote.txid, txid: remote.txid,
    locationId: null, status: remote.status, statusDetail: remote.statusDetail,
    amountCents: remote.amountCents, currency: "BRL", externalReference: orderId,
    pixCopiaECola: remote.status === "pending" ? "pix-code" : null, qrCodeImage: null,
    expiresAt: new Date(Date.now() + 3_600_000), metadata: { correlationIDFromProvider: true }
  };
}

async function setup(t: test.TestContext, couponOverrides: Partial<{ active: boolean; validFrom: Date; validUntil: Date }> = {}) {
  const suffix = randomUUID().slice(0, 8);
  const email = `coupon-${randomUUID()}@example.test`;
  const user = await prisma.user.create({ data: {
    name: "Coupon Test", email, emailNormalized: email, passwordHash: "test-only", status: "active", emailVerifiedAt: new Date()
  } });
  await prisma.gameAccount.create({ data: {
    userId: user.id, gameLogin: `cpn${suffix}`, gameAccountId: String(Math.floor(Math.random() * 1_000_000_000)),
    status: "linked", linkedAt: new Date(), verifiedAt: new Date()
  } });
  const packages = await Promise.all([PRICE_CENTS, 5000].map((priceCents, index) => prisma.storePackage.create({ data: {
    code: `cpn_${suffix}_${index}`, name: `Pacote cupom ${index}`, upAmount: RC_AMOUNT, bonusAmount: 200,
    priceCents, currency: "BRL", isActive: true, displayOrder: 999
  } })));
  const code = `T${suffix.toUpperCase()}`;
  const coupon = await prisma.coupon.create({ data: {
    code, discountPercent: 10, active: true, appliesTo: "ROYAL_COIN", maxUsesPerUser: 1,
    validFrom: new Date(Date.now() - 60_000), validUntil: new Date(Date.now() + 86_400_000), ...couponOverrides
  } });

  // Estado remoto simulado da Woovi por correlationID (= order.id).
  const remote = new Map<string, Remote>();
  const control: { lookupError: AppError | null } = { lookupError: null };
  const auth = mock.method(authService, "getCurrentUser", async () => user);
  const verified = mock.method(authService, "requireVerifiedUser", async () => {});
  const enabled = mock.method(wooviPixService, "isEnabled", () => true);
  const created = mock.method(wooviPixService, "createPixCharge", async (input: CreatePixChargeInput) => {
    const state: Remote = { status: "pending", statusDetail: "ACTIVE", txid: `cpn-${randomUUID()}`, amountCents: input.amountCents };
    remote.set(input.orderId, state);
    return pixCharge(input.orderId, state);
  });
  const queried = mock.method(wooviPixService, "getPixCharge", async ({ providerPaymentId }: { providerPaymentId?: string | null }) => {
    if (control.lookupError) throw control.lookupError;
    const state = remote.get(providerPaymentId!);
    if (!state) throw new AppError(404, "WOOVI_CHARGE_NOT_FOUND", "not found");
    return pixCharge(providerPaymentId!, state);
  });
  const delivery = mock.method(gameDeliveryService, "processDeliveryById", async () => null);

  t.after(async () => {
    for (const item of [auth, verified, enabled, created, queried, delivery]) item.mock.restore();
    const userId = user.id;
    await prisma.userRewardCycleProgressEvent.deleteMany({ where: { userId } });
    await prisma.userRewardCycle.deleteMany({ where: { userId } });
    await prisma.paymentAuditLog.deleteMany({ where: { userId } });
    await prisma.walletTransaction.updateMany({ where: { userId }, data: { rewardDeliveryId: null } });
    await prisma.gameDelivery.deleteMany({ where: { userId } });
    await prisma.rewardDelivery.deleteMany({ where: { userId } });
    await prisma.walletTransaction.deleteMany({ where: { userId } });
    await prisma.couponRedemption.deleteMany({ where: { userId } });
    await prisma.idempotencyKey.deleteMany({ where: { userId } });
    await prisma.order.updateMany({ where: { userId }, data: { paymentId: null } });
    await prisma.payment.deleteMany({ where: { userId } });
    await prisma.order.deleteMany({ where: { userId } });
    await prisma.coupon.delete({ where: { id: coupon.id } });
    await prisma.storePackage.deleteMany({ where: { id: { in: packages.map((item) => item.id) } } });
    await prisma.gameAccount.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  });

  const buy = (packageCode: string, couponCode?: string) => ordersService.createOrder(
    couponCode === undefined ? { packageCode } : { packageCode, couponCode }, {}, `coupon-test:${randomUUID()}`
  );
  return { user, coupon, code, packages, remote, control, created, buy };
}

function webhook() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const service = new WooviWebhookService(() => publicKey.export({ type: "spki", format: "pem" }).toString());
  return (orderId: string, txid: string, value: number) => {
    const payload = JSON.stringify({
      event: "OPENPIX:CHARGE_COMPLETED",
      charge: { correlationID: orderId, transactionID: txid, status: "COMPLETED", value }
    });
    return service.handle(payload, createSign("RSA-SHA256").update(payload).sign(privateKey, "base64"), `coupon-${randomUUID()}`);
  };
}

async function rejectsWithCode(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => error instanceof AppError && error.code === code);
}

test("calculo em centavos: desconto arredondado para baixo e valor final = preco - desconto", () => {
  assert.deepEqual(computeCouponDiscount(1999, 10), { discountCents: 199, finalCents: 1800 });
  assert.deepEqual(computeCouponDiscount(1000, 10), { discountCents: 100, finalCents: 900 });
  assert.deepEqual(computeCouponDiscount(15, 10), { discountCents: 1, finalCents: 14 });
  assert.deepEqual(computeCouponDiscount(9, 10), { discountCents: 0, finalCents: 9 });
});

test("cupom valido: cobra o valor final, webhook com valor cheio nao aprova, valor final aprova e entrega RC integral", async (t) => {
  const ctx = await setup(t);
  const result = await ctx.buy(ctx.packages[0]!.code, ctx.code.toLowerCase());
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.order.amountCents, 1800);
  assert.equal(result.body.order.originalAmountCents, PRICE_CENTS);
  assert.equal(result.body.order.discountCents, 199);
  assert.equal(result.body.order.rewardAmount, RC_AMOUNT);
  assert.equal(result.body.payment.amountCents, 1800);
  assert.equal(ctx.created.mock.calls[0]?.arguments[0].amountCents, 1800);

  const order = await prisma.order.findUniqueOrThrow({ where: { id: result.body.order.id }, include: { payment: true, couponRedemption: true } });
  assert.equal(order.couponId, ctx.coupon.id);
  assert.equal(order.couponRedemption?.status, "reserved");
  assert.equal(order.couponRedemption?.discountCents, 199);

  // Valor pago = preco cheio (diferente do final): nem webhook nem polling aprovam.
  const remote = ctx.remote.get(order.id)!;
  const send = webhook();
  const wrongValue = await send(order.id, remote.txid, PRICE_CENTS);
  assert.equal((wrongValue as { approved?: boolean }).approved, false);
  assert.equal((wrongValue as { reason?: string }).reason, "amount_mismatch");
  Object.assign(remote, { status: "approved", statusDetail: "COMPLETED", amountCents: PRICE_CENTS });
  assert.equal((await ordersService.getCurrentUserOrderStatus(order.orderNumber, {})).order.status, "pending_payment");
  assert.equal((await prisma.payment.findUniqueOrThrow({ where: { id: order.payment!.id } })).status, "pending");
  assert.equal((await prisma.couponRedemption.findUniqueOrThrow({ where: { orderId: order.id } })).status, "reserved");

  // Valor final correto (polling do usuario, mesmo reconciliador do cron) aprova.
  remote.amountCents = 1800;
  const approved = await ordersService.getCurrentUserOrderStatus(order.orderNumber, {});
  assert.equal(approved.order.status, "paid");
  assert.equal(approved.order.originalPriceCents, PRICE_CENTS);
  assert.equal(approved.order.discountCents, 199);
  const paid = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true, couponRedemption: true } });
  assert.equal(paid.status, "paid");
  assert.equal(paid.payment?.status, "approved");
  assert.equal(paid.couponRedemption?.status, "consumed");
  assert.ok(paid.couponRedemption?.consumedAt);
  const wallet = await prisma.walletTransaction.findFirstOrThrow({ where: { orderId: order.id } });
  assert.equal(wallet.amount, RC_AMOUNT);
  const reward = await prisma.rewardDelivery.findFirstOrThrow({ where: { orderId: order.id } });
  assert.equal(reward.rewardAmount, RC_AMOUNT);
  // Reward Scale segue o RC creditado, nao o valor pago.
  const progress = await prisma.userRewardCycleProgressEvent.findFirstOrThrow({ where: { userId: ctx.user.id, orderId: order.id } });
  assert.equal(progress.amountUp, RC_AMOUNT);

  // Segundo uso pela mesma conta: recusado sem criar pedido (criacao e previa).
  const before = await prisma.order.count({ where: { userId: ctx.user.id } });
  await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, ctx.code), "COUPON_ALREADY_USED");
  await rejectsWithCode(ctx.buy(ctx.packages[1]!.code, ctx.code), "COUPON_ALREADY_USED");
  await rejectsWithCode(ordersService.previewCoupon({ packageCode: ctx.packages[0]!.code, couponCode: ctx.code }, {}), "COUPON_ALREADY_USED");
  assert.equal(await prisma.order.count({ where: { userId: ctx.user.id } }), before);
  const audit = await prisma.paymentAuditLog.findFirst({ where: { userId: ctx.user.id, eventType: "ORDER_CREATE_FAILED", reason: "coupon_already_used" } });
  assert.ok(audit);
});

test("duas compras simultaneas com o cupom em pacotes diferentes: so uma reserva", async (t) => {
  const ctx = await setup(t);
  const results = await Promise.allSettled([ctx.buy(ctx.packages[0]!.code, ctx.code), ctx.buy(ctx.packages[1]!.code, ctx.code)]);
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 1);
  const rejected = results.find((item) => item.status === "rejected") as PromiseRejectedResult;
  assert.ok(rejected.reason instanceof AppError && rejected.reason.code === "COUPON_IN_USE", String(rejected.reason));
  assert.equal(await prisma.couponRedemption.count({ where: { userId: ctx.user.id, status: { in: ["reserved", "consumed"] } } }), 1);
  assert.equal(await prisma.order.count({ where: { userId: ctx.user.id } }), 1);
});

test("compras simultaneas com cupom no mesmo pacote reaproveitam o mesmo pedido/Pix", async (t) => {
  const ctx = await setup(t);
  const results = await Promise.allSettled(Array.from({ length: 4 }, () => ctx.buy(ctx.packages[0]!.code, ctx.code)));
  assert.equal(results.filter((item) => item.status === "fulfilled").length, 4);
  assert.equal(await prisma.order.count({ where: { userId: ctx.user.id } }), 1);
  assert.equal(ctx.created.mock.callCount(), 1);
  assert.equal(await prisma.couponRedemption.count({ where: { userId: ctx.user.id } }), 1);
});

test("Pix com cupom confirmado como EXPIRED libera o cupom; novo pedido pode usar de novo", async (t) => {
  const ctx = await setup(t);
  const first = await ctx.buy(ctx.packages[0]!.code, ctx.code);
  // Enquanto reservado, outro pacote nao pode usar o cupom.
  await rejectsWithCode(ctx.buy(ctx.packages[1]!.code, ctx.code), "COUPON_IN_USE");
  await rejectsWithCode(ordersService.previewCoupon({ packageCode: ctx.packages[1]!.code, couponCode: ctx.code }, {}), "COUPON_IN_USE");

  ctx.remote.get(first.body.order.id)!.status = "expired";
  ctx.remote.get(first.body.order.id)!.statusDetail = "EXPIRED";
  const reopened = await ordersService.openCurrentUserPix(first.body.order.orderNumber, {});
  assert.equal(reopened.order.status, "expired");
  assert.equal((await prisma.couponRedemption.findUniqueOrThrow({ where: { orderId: first.body.order.id } })).status, "released");

  const preview = await ordersService.previewCoupon({ packageCode: ctx.packages[1]!.code, couponCode: ctx.code }, {});
  assert.equal(preview.amountCents, 4500);
  const second = await ctx.buy(ctx.packages[1]!.code, ctx.code);
  assert.equal(second.body.order.amountCents, 4500);
  assert.equal((await prisma.couponRedemption.findUniqueOrThrow({ where: { orderId: second.body.order.id } })).status, "reserved");

  // Confirmacao tardia do Pix expirado: o dinheiro e honrado, o cupom nao e usado duas
  // vezes e a divergencia fica auditada para reconciliacao.
  const send = webhook();
  const late = await send(first.body.order.id, ctx.remote.get(first.body.order.id)!.txid, 1800);
  assert.equal((late as { approved?: boolean }).approved, true);
  assert.equal((await prisma.couponRedemption.findUniqueOrThrow({ where: { orderId: first.body.order.id } })).status, "released");
  assert.ok(await prisma.paymentAuditLog.findFirst({ where: { orderId: first.body.order.id, eventType: "COUPON_LATE_APPROVAL_CONFLICT" } }));
  assert.equal(await prisma.couponRedemption.count({ where: { userId: ctx.user.id, status: { in: ["reserved", "consumed"] } } }), 1);
});

for (const [label, overrides, code] of [
  ["inativo", { active: false }, "COUPON_INACTIVE"],
  ["expirado", { validFrom: new Date(Date.now() - 172_800_000), validUntil: new Date(Date.now() - 60_000) }, "COUPON_EXPIRED"],
  ["ainda nao iniciado", { validFrom: new Date(Date.now() + 60_000), validUntil: new Date(Date.now() + 172_800_000) }, "COUPON_EXPIRED"]
] as const) {
  test(`cupom ${label} e recusado sem criar pedido`, async (t) => {
    const ctx = await setup(t, overrides);
    await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, ctx.code), code);
    await rejectsWithCode(ordersService.previewCoupon({ packageCode: ctx.packages[0]!.code, couponCode: ctx.code }, {}), code);
    assert.equal(await prisma.order.count({ where: { userId: ctx.user.id } }), 0);
    assert.equal(await prisma.idempotencyKey.count({ where: { userId: ctx.user.id } }), 0);
    assert.equal(ctx.created.mock.callCount(), 0);
  });
}

test("codigo inexistente e recusado sem criar pedido (nao cai para preco cheio)", async (t) => {
  const ctx = await setup(t);
  await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, "NAO-EXISTE"), "COUPON_INVALID");
  assert.equal(await prisma.order.count({ where: { userId: ctx.user.id } }), 0);
  assert.equal(ctx.created.mock.callCount(), 0);
});

test("preco/desconto enviados pelo frontend sao recusados pelo schema", async (t) => {
  const ctx = await setup(t);
  for (const extra of [{ amountCents: 1 }, { discountCents: 1999 }, { priceCents: 1 }, { originalAmountCents: 1 }, { finalCents: 1 }]) {
    assert.throws(() => createOrderSchema.parse({ packageCode: ctx.packages[0]!.code, couponCode: ctx.code, ...extra }));
    await assert.rejects(ordersService.createOrder({ packageCode: ctx.packages[0]!.code, couponCode: ctx.code, ...extra }, {}, `coupon-test:${randomUUID()}`));
  }
  assert.equal(await prisma.order.count({ where: { userId: ctx.user.id } }), 0);
});

test("reuso de Pix nao mistura pedido com e sem cupom", async (t) => {
  const ctx = await setup(t);
  const plain = await ctx.buy(ctx.packages[0]!.code);
  assert.equal(plain.body.order.amountCents, PRICE_CENTS);
  assert.equal(plain.body.order.discountCents, 0);

  const withCoupon = await ctx.buy(ctx.packages[0]!.code, ctx.code);
  assert.notEqual(withCoupon.body.order.id, plain.body.order.id);
  assert.equal(withCoupon.body.order.amountCents, 1800);
  assert.equal(withCoupon.body.reusedExistingCharge, false);

  const plainAgain = await ctx.buy(ctx.packages[0]!.code);
  assert.equal(plainAgain.body.order.id, plain.body.order.id);
  assert.equal(plainAgain.body.reusedExistingCharge, true);
  const couponAgain = await ctx.buy(ctx.packages[0]!.code, ctx.code);
  assert.equal(couponAgain.body.order.id, withCoupon.body.order.id);
  assert.equal(couponAgain.body.reusedExistingCharge, true);
  assert.equal(ctx.created.mock.callCount(), 2);
});

test("idempotency-key reutilizada com e sem cupom e conflito", async (t) => {
  const ctx = await setup(t);
  const key = `coupon-test:${randomUUID()}`;
  await ordersService.createOrder({ packageCode: ctx.packages[0]!.code }, {}, key);
  await rejectsWithCode(ordersService.createOrder({ packageCode: ctx.packages[0]!.code, couponCode: ctx.code }, {}, key), "CONFLICT");
});

test("banco impede duas redemptions ativas do mesmo cupom pela mesma conta", async (t) => {
  const ctx = await setup(t);
  const first = await ctx.buy(ctx.packages[0]!.code, ctx.code);
  const other = await ctx.buy(ctx.packages[1]!.code);
  await assert.rejects(
    prisma.couponRedemption.create({ data: { couponId: ctx.coupon.id, userId: ctx.user.id, orderId: other.body.order.id, status: "reserved", discountCents: 1 } }),
    (error: unknown) => (error as { code?: string }).code === "P2002"
  );
  // Pedido com cupom exige valores coerentes (amount = original - desconto).
  await assert.rejects(prisma.order.update({ where: { id: first.body.order.id }, data: { amountCents: 1 } }));
});

test("ROYAL10 de Natal: novo uso por conta, valido ate o fim de 25/12 em Brasilia", async () => {
  const coupon = await prisma.coupon.findUniqueOrThrow({ where: { code: "ROYAL10" } });
  const previous = await prisma.coupon.findUniqueOrThrow({ where: { code: "ROYAL10_2026_10" } });
  assert.equal(previous.active, false);
  assert.notEqual(coupon.id, previous.id);
  assert.equal(coupon.discountPercent, 10);
  assert.equal(coupon.appliesTo, "ROYAL_COIN");
  assert.equal(coupon.maxUsesPerUser, 1);
  const userId = randomUUID();
  const pack = { code: "natal", priceCents: 1000, currency: "BRL" };
  const priceAt = (date: string) => couponsService.priceStorePackage(userId, pack, "Royal10", { now: new Date(date) });
  assert.equal((await priceAt("2026-12-25T23:59:59.999-03:00")).amountCents, 900);
  await rejectsWithCode(priceAt("2026-12-26T00:00:00-03:00"), "COUPON_EXPIRED");
});

test("rate limit de cupom: so conta requisicoes com couponCode e bloqueia apos o limite", async (t) => {
  const { couponValidationRateLimit, resetRateLimitsForTests } = await import("../security/rate-limit.js");
  const { sessionsService } = await import("../sessions/sessions.service.js");
  const { sessionCookieName } = await import("../../config/cookies.js");
  const { env } = await import("../../config/env.js");
  resetRateLimitsForTests();
  t.after(() => resetRateLimitsForTests());
  const session = t.mock.method(sessionsService, "findValidSession", async () => ({ userId: randomUUID() }) as never);
  const request = (body: unknown) => ({ body, cookies: { [sessionCookieName]: "token" }, ip: "10.77.0.1" }) as never;

  await couponValidationRateLimit(request({ packageCode: "p" }), {} as never);
  assert.equal(session.mock.callCount(), 0);
  for (let attempt = 0; attempt < env.COUPON_VALIDATION_RATE_LIMIT_MAX; attempt++) {
    await couponValidationRateLimit(request({ packageCode: "p", couponCode: `X${attempt}` }), {} as never);
  }
  await rejectsWithCode(couponValidationRateLimit(request({ packageCode: "p", couponCode: "Y" }), {} as never), "RATE_LIMITED");
});

// --- Falha na criacao da cobranca Pix com cupom reservado ---

const otherPackagePreview = (ctx: Awaited<ReturnType<typeof setup>>) =>
  ordersService.previewCoupon({ packageCode: ctx.packages[1]!.code, couponCode: ctx.code }, {});

async function backdate(orderId: string) {
  await prisma.order.update({ where: { id: orderId }, data: { createdAt: new Date(Date.now() - 3 * 60_000) } });
}

for (const code of ["WOOVI_CHARGE_REJECTED", "WOOVI_RATE_LIMITED", "WOOVI_NOT_CONFIGURED"] as const) {
  test(`falha definitiva (${code}) encerra o pedido e libera o cupom na mesma transacao`, async (t) => {
    const ctx = await setup(t);
    ctx.created.mock.mockImplementationOnce(async () => { throw new AppError(503, code, "falha"); });
    await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, ctx.code), code);
    const order = await prisma.order.findFirstOrThrow({ where: { userId: ctx.user.id }, include: { payment: true, couponRedemption: true } });
    assert.equal(order.status, "failed");
    assert.equal(order.payment?.status, "failed");
    assert.equal(order.couponRedemption?.status, "released");
    assert.ok(await prisma.paymentAuditLog.findFirst({ where: { orderId: order.id, eventType: "ORDER_CLOSED_WITHOUT_PIX_CHARGE" } }));
    // Pode tentar de novo na hora, em qualquer pacote.
    const retry = await ctx.buy(ctx.packages[1]!.code, ctx.code);
    assert.equal(retry.statusCode, 201);
    assert.notEqual(retry.body.order.id, order.id);
    assert.equal(await prisma.couponRedemption.count({ where: { userId: ctx.user.id, status: "reserved" } }), 1);
  });
}

test("falha ambigua (timeout) mantem a reserva; Woovi sem a cobranca depois do prazo libera o cupom", async (t) => {
  const ctx = await setup(t);
  ctx.created.mock.mockImplementationOnce(async () => { throw new AppError(503, "WOOVI_TIMEOUT", "timeout"); });
  await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, ctx.code), "WOOVI_TIMEOUT");
  const order = await prisma.order.findFirstOrThrow({ where: { userId: ctx.user.id }, include: { couponRedemption: true } });
  assert.equal(order.status, "pending_payment");
  assert.equal(order.couponRedemption?.status, "reserved");
  // Dentro do prazo: nao consulta nem libera as cegas.
  await rejectsWithCode(otherPackagePreview(ctx), "COUPON_IN_USE");
  assert.equal((await prisma.couponRedemption.findUniqueOrThrow({ where: { orderId: order.id } })).status, "reserved");

  await backdate(order.id);
  const preview = await otherPackagePreview(ctx);
  assert.equal(preview.amountCents, 4500);
  const closed = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true, couponRedemption: true } });
  assert.equal(closed.status, "failed");
  assert.equal(closed.payment?.failureReason, "pix_charge_never_created");
  assert.equal(closed.couponRedemption?.status, "released");
  assert.equal((await ctx.buy(ctx.packages[1]!.code, ctx.code)).statusCode, 201);
});

test("falha ambigua: Woovi indisponivel na reconciliacao mantem a reserva (fail closed)", async (t) => {
  const ctx = await setup(t);
  ctx.created.mock.mockImplementationOnce(async () => { throw new AppError(503, "WOOVI_TIMEOUT", "timeout"); });
  await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, ctx.code), "WOOVI_TIMEOUT");
  const order = await prisma.order.findFirstOrThrow({ where: { userId: ctx.user.id } });
  await backdate(order.id);
  ctx.control.lookupError = new AppError(503, "WOOVI_TIMEOUT", "timeout");
  await rejectsWithCode(otherPackagePreview(ctx), "COUPON_IN_USE");
  const still = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { couponRedemption: true } });
  assert.equal(still.status, "pending_payment");
  assert.equal(still.couponRedemption?.status, "reserved");
});

test("falha ambigua: cobranca criada de fato e paga e consumida pela reconciliacao", async (t) => {
  const ctx = await setup(t);
  ctx.created.mock.mockImplementationOnce(async (input: CreatePixChargeInput) => {
    // A Woovi criou a cobranca, mas a resposta nunca chegou.
    ctx.remote.set(input.orderId, { status: "approved", statusDetail: "COMPLETED", txid: `late-${randomUUID()}`, amountCents: input.amountCents });
    throw new AppError(503, "WOOVI_TIMEOUT", "timeout");
  });
  await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, ctx.code), "WOOVI_TIMEOUT");
  const order = await prisma.order.findFirstOrThrow({ where: { userId: ctx.user.id } });
  await backdate(order.id);
  await rejectsWithCode(otherPackagePreview(ctx), "COUPON_ALREADY_USED");
  const paid = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true, couponRedemption: true } });
  assert.equal(paid.status, "paid");
  assert.equal(paid.payment?.providerTxid, ctx.remote.get(order.id)!.txid);
  assert.equal(paid.couponRedemption?.status, "consumed");
});

test("falha ambigua: cobranca criada e ativa passa a ser reaproveitada; EXPIRED depois libera", async (t) => {
  const ctx = await setup(t);
  ctx.created.mock.mockImplementationOnce(async (input: CreatePixChargeInput) => {
    ctx.remote.set(input.orderId, { status: "pending", statusDetail: "ACTIVE", txid: `late-${randomUUID()}`, amountCents: input.amountCents });
    throw new AppError(503, "WOOVI_TIMEOUT", "timeout");
  });
  await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, ctx.code), "WOOVI_TIMEOUT");
  const order = await prisma.order.findFirstOrThrow({ where: { userId: ctx.user.id } });
  await backdate(order.id);
  await rejectsWithCode(otherPackagePreview(ctx), "COUPON_IN_USE");
  const attached = await prisma.payment.findFirstOrThrow({ where: { orderId: order.id } });
  assert.equal(attached.providerPaymentId, order.id);
  const reused = await ctx.buy(ctx.packages[0]!.code, ctx.code);
  assert.equal(reused.body.order.id, order.id);
  assert.equal(reused.body.reusedExistingCharge, true);

  Object.assign(ctx.remote.get(order.id)!, { status: "expired", statusDetail: "EXPIRED" });
  await ordersService.openCurrentUserPix(order.orderNumber, {});
  assert.equal((await prisma.couponRedemption.findUniqueOrThrow({ where: { orderId: order.id } })).status, "released");
});

test("cron de reconciliacao resolve pedido sem cobranca mesmo sem o jogador voltar a loja", async (t) => {
  const ctx = await setup(t);
  ctx.created.mock.mockImplementationOnce(async () => { throw new AppError(503, "WOOVI_TIMEOUT", "timeout"); });
  await rejectsWithCode(ctx.buy(ctx.packages[0]!.code, ctx.code), "WOOVI_TIMEOUT");
  const order = await prisma.order.findFirstOrThrow({ where: { userId: ctx.user.id } });
  await backdate(order.id);
  const { wooviPaymentReconciliationService } = await import("../orders/woovi-payment-reconciliation.service.js");
  await prisma.idempotencyKey.deleteMany({ where: { scope: "job_lease", key: "woovi_payment_reconciliation" } });
  const summary = await wooviPaymentReconciliationService.runOnce();
  assert.ok((summary.chargelessCouponOrdersClosed ?? 0) >= 1, JSON.stringify(summary));
  assert.equal((await prisma.couponRedemption.findUniqueOrThrow({ where: { orderId: order.id } })).status, "released");
});

test("cliente Woovi: 4xx na criacao e recusa definitiva; 5xx continua ambiguo", async () => {
  const { WooviHttpClient } = await import("../payments/providers/woovi/woovi-http-client.js");
  const client = (status: number) => new WooviHttpClient(
    { appId: "test-only", baseUrl: "https://api.woovi.com", timeoutMs: 1000 },
    (async () => new Response(JSON.stringify({ error: "x" }), { status })) as typeof fetch
  );
  await rejectsWithCode(client(400).request("api/v1/charge", { method: "POST", body: {} }), "WOOVI_CHARGE_REJECTED");
  await rejectsWithCode(client(500).request("api/v1/charge", { method: "POST", body: {} }), "WOOVI_CHARGE_CREATION_FAILED");
  await rejectsWithCode(client(429).request("api/v1/charge", { method: "POST", body: {} }), "WOOVI_RATE_LIMITED");
});
