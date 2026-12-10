import assert from "node:assert/strict";
import { createSign, generateKeyPairSync, randomUUID } from "node:crypto";
import test, { mock } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { dashboardRepository } from "../dashboard/dashboard.repository.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { ordersService } from "../orders/orders.service.js";
import type { CreatePixChargeInput, NormalizedPaymentStatus, PixCharge } from "../payments/payment-provider.types.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import { WooviWebhookService } from "../payments/woovi-webhook.service.js";
import { userRewardCycleService } from "./reward-cycle.service.js";
import {
  SEASON_RETIRED_PACKAGE_CODES,
  SEASON_REWARD_CONTENTS,
  SEASON_REWARD_RANKS,
  SEASON_STORE_PACKAGES
} from "./season-config.js";

// Integracao com PostgreSQL REAL (backend/.env.test) da troca de temporada aplicada pela
// migration 20261019000000_season_reward_scale_and_store_packages. Woovi, autenticacao e
// entrega no GF sao simulados; o banco nao.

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

async function setupPlayer(t: test.TestContext) {
  const suffix = randomUUID().slice(0, 8);
  const email = `season-${randomUUID()}@example.test`;
  const user = await prisma.user.create({ data: {
    name: "Season Test", email, emailNormalized: email, passwordHash: "test-only", status: "active", emailVerifiedAt: new Date()
  } });
  await prisma.gameAccount.create({ data: {
    userId: user.id, gameLogin: `ssn${suffix}`, gameAccountId: String(Math.floor(Math.random() * 1_000_000_000)),
    status: "linked", linkedAt: new Date(), verifiedAt: new Date()
  } });

  const remote = new Map<string, Remote>();
  const auth = mock.method(authService, "getCurrentUser", async () => user);
  const verified = mock.method(authService, "requireVerifiedUser", async () => {});
  const enabled = mock.method(wooviPixService, "isEnabled", () => true);
  const created = mock.method(wooviPixService, "createPixCharge", async (input: CreatePixChargeInput) => {
    const state: Remote = { status: "pending", statusDetail: "ACTIVE", txid: `ssn-${randomUUID()}`, amountCents: input.amountCents };
    remote.set(input.orderId, state);
    return pixCharge(input.orderId, state);
  });
  const queried = mock.method(wooviPixService, "getPixCharge", async ({ providerPaymentId }: { providerPaymentId?: string | null }) => {
    const state = remote.get(providerPaymentId!);
    if (!state) throw new AppError(404, "WOOVI_CHARGE_NOT_FOUND", "not found");
    return pixCharge(providerPaymentId!, state);
  });
  const delivery = mock.method(gameDeliveryService, "processDeliveryById", async () => null);

  t.after(async () => {
    for (const item of [auth, verified, enabled, created, queried, delivery]) item.mock.restore();
    const userId = user.id;
    await prisma.userRewardCycleProgressEvent.deleteMany({ where: { userId } });
    await prisma.gameDelivery.deleteMany({ where: { userId } });
    await prisma.userRewardTierClaim.deleteMany({ where: { userId } });
    await prisma.userRewardCycle.deleteMany({ where: { userId } });
    await prisma.paymentAuditLog.deleteMany({ where: { userId } });
    await prisma.walletTransaction.updateMany({ where: { userId }, data: { rewardDeliveryId: null } });
    await prisma.rewardDelivery.deleteMany({ where: { userId } });
    await prisma.walletTransaction.deleteMany({ where: { userId } });
    await prisma.couponRedemption.deleteMany({ where: { userId } });
    await prisma.idempotencyKey.deleteMany({ where: { userId } });
    await prisma.order.updateMany({ where: { userId }, data: { paymentId: null } });
    await prisma.payment.deleteMany({ where: { userId } });
    await prisma.order.deleteMany({ where: { userId } });
    await prisma.gameAccount.deleteMany({ where: { userId } });
    await prisma.user.delete({ where: { id: userId } });
  });

  const buy = (packageCode: string, couponCode?: string) => ordersService.createOrder(
    couponCode === undefined ? { packageCode } : { packageCode, couponCode }, {}, `season-test:${randomUUID()}`
  );
  return { user, remote, buy };
}

async function setAccumulated(userId: string, accumulatedUp: number) {
  const cycle = await userRewardCycleService.getOrCreateActiveCycle(userId);
  await prisma.userRewardCycle.update({ where: { id: cycle.id }, data: { accumulatedUp } });
}

function claim(userId: string, tierCode: string) {
  return userRewardCycleService.claimTier({
    userId, tierCode, body: { optionKey: "A" }, idempotencyKey: `season-claim:${randomUUID()}`, requestInfo: {}
  });
}

function webhook() {
  const { publicKey, privateKey } = generateKeyPairSync("rsa", { modulusLength: 2048 });
  const service = new WooviWebhookService(() => publicKey.export({ type: "spki", format: "pem" }).toString());
  return (orderId: string, txid: string, value: number) => {
    const payload = JSON.stringify({
      event: "OPENPIX:CHARGE_COMPLETED",
      charge: { correlationID: orderId, transactionID: txid, status: "COMPLETED", value }
    });
    return service.handle(payload, createSign("RSA-SHA256").update(payload).sign(privateKey, "base64"), `season-${randomUUID()}`);
  };
}

async function payAndAssertCredit(userId: string, remote: Map<string, Remote>, orderId: string, paidCents: number, expectedRc: number) {
  const state = remote.get(orderId)!;
  const result = await webhook()(orderId, state.txid, paidCents);
  assert.equal((result as { approved?: boolean }).approved, true);
  const order = await prisma.order.findUniqueOrThrow({ where: { id: orderId }, include: { payment: true } });
  assert.equal(order.status, "paid");
  assert.equal(order.payment?.amountCents, paidCents);
  const wallet = await prisma.walletTransaction.findFirstOrThrow({ where: { orderId } });
  assert.equal(wallet.amount, expectedRc);
  const reward = await prisma.rewardDelivery.findFirstOrThrow({ where: { orderId } });
  assert.equal(reward.rewardAmount, expectedRc);
  const progress = await prisma.userRewardCycleProgressEvent.findFirstOrThrow({ where: { userId, orderId } });
  assert.equal(progress.amountUp, expectedRc);
  const cycle = await prisma.userRewardCycle.findFirstOrThrow({ where: { userId, status: "active" } });
  assert.equal(cycle.accumulatedUp, expectedRc);
}

test("migration da temporada: 7 ranks com limites, caixas e conteudo novos", async () => {
  const tiers = await prisma.rewardTier.findMany({
    where: { code: { in: SEASON_REWARD_RANKS.map((rank) => rank.rankKey) } },
    orderBy: { displayOrder: "asc" },
    include: { options: { where: { isActive: true }, include: { contents: { orderBy: { displayOrder: "asc" } } } } }
  });
  assert.deepEqual(tiers.map((tier) => tier.requiredUpTotal), [3000, 6000, 9000, 13000, 17000, 23000, 30000]);
  assert.deepEqual(tiers.map((tier) => tier.boxGameItemId), [62762, 62763, 62764, 62765, 62766, 62767, 62768]);
  for (const tier of tiers) {
    assert.equal(tier.isActive, true);
    assert.equal(tier.options.length, 1, `${tier.code} deve ter so a opcao A ativa`);
    const option = tier.options[0]!;
    assert.equal(option.optionKey, "A");
    assert.equal(option.boxItemId, tier.boxGameItemId);
    assert.deepEqual(
      option.contents.map((c) => (c.label ? [c.itemId, c.quantity, c.label] : [c.itemId, c.quantity])),
      SEASON_REWARD_CONTENTS[tier.code]!.map((c) => [...c])
    );
  }
});

test("migration da temporada: pacotes novos ativos e retirados mantidos inativos", async () => {
  const active = await prisma.storePackage.findMany({ where: { isActive: true }, orderBy: { displayOrder: "asc" } });
  assert.deepEqual(
    active.map(({ code, upAmount, bonusAmount, priceCents }) => ({ code, upAmount, bonusAmount, priceCents })),
    SEASON_STORE_PACKAGES.map((pkg) => ({ ...pkg }))
  );
  const retired = await prisma.storePackage.findMany({ where: { code: { in: [...SEASON_RETIRED_PACKAGE_CODES] } } });
  assert.equal(retired.length, 3, "pacotes retirados continuam no banco para historico");
  assert.ok(retired.every((pkg) => !pkg.isActive));
});

test("cada rank enfileira somente a caixa nova x1", async (t) => {
  const { user } = await setupPlayer(t);
  await setAccumulated(user.id, 30000);
  for (const rank of SEASON_REWARD_RANKS) {
    const before = await prisma.gameDelivery.count({ where: { userId: user.id } });
    await claim(user.id, rank.rankKey);
    const deliveries = await prisma.gameDelivery.findMany({ where: { userId: user.id, rewardTierCode: rank.rankKey } });
    assert.equal(await prisma.gameDelivery.count({ where: { userId: user.id } }), before + 1, `${rank.rankKey}: uma unica entrega`);
    assert.equal(deliveries.length, 1);
    assert.equal(deliveries[0]!.type, "REWARD_BOX");
    assert.equal(deliveries[0]!.itemId, rank.defaultBoxItemId);
    assert.equal(deliveries[0]!.itemQuantity, 1);
  }
});

test("limites novos: 2.999 nao atinge R1, 3.000 atinge, 30.000 atinge R7", async (t) => {
  const { user } = await setupPlayer(t);
  await setAccumulated(user.id, 2999);
  await assert.rejects(claim(user.id, "rank_1"), (error: unknown) => error instanceof AppError && error.statusCode === 409);
  assert.equal(await prisma.gameDelivery.count({ where: { userId: user.id } }), 0);

  await setAccumulated(user.id, 3000);
  await claim(user.id, "rank_1");
  await assert.rejects(claim(user.id, "rank_2"), (error: unknown) => error instanceof AppError && error.statusCode === 409);

  await setAccumulated(user.id, 29999);
  await assert.rejects(claim(user.id, "rank_7"), (error: unknown) => error instanceof AppError && error.statusCode === 409);
  await setAccumulated(user.id, 30000);
  await claim(user.id, "rank_7");
  const r7 = await prisma.gameDelivery.findFirstOrThrow({ where: { userId: user.id, rewardTierCode: "rank_7" } });
  assert.equal(r7.itemId, 62579);
});

test("pacote 30.000 (royal_coin_32000): paga R$ 300, credita 32.000 RC e soma 32.000 pontos", async (t) => {
  const { user, remote, buy } = await setupPlayer(t);
  const result = await buy("royal_coin_32000");
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.order.amountCents, 30000);
  assert.equal(result.body.order.rewardAmount, 32000);
  await payAndAssertCredit(user.id, remote, result.body.order.id, 30000, 32000);
});

test("pacote 30.000 com ROYAL10: paga R$ 270, credita 32.000 RC e soma 32.000 pontos", async (t) => {
  const coupon = await prisma.coupon.findUniqueOrThrow({ where: { code: "ROYAL10" } });
  // ROYAL10 vale 2 dias a partir do deploy; aqui a janela e aberta so durante o teste.
  await prisma.coupon.update({ where: { id: coupon.id }, data: {
    active: true, validFrom: new Date(Date.now() - 60_000), validUntil: new Date(Date.now() + 86_400_000)
  } });
  t.after(() => prisma.coupon.update({ where: { id: coupon.id }, data: {
    active: coupon.active, validFrom: coupon.validFrom, validUntil: coupon.validUntil
  } }));
  const { user, remote, buy } = await setupPlayer(t);
  const result = await buy("royal_coin_32000", "ROYAL10");
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.order.amountCents, 27000);
  assert.equal(result.body.order.originalAmountCents, 30000);
  assert.equal(result.body.order.discountCents, 3000);
  assert.equal(result.body.order.rewardAmount, 32000);
  await payAndAssertCredit(user.id, remote, result.body.order.id, 27000, 32000);
});

test("pacotes retirados nao podem ser comprados", async (t) => {
  const { user, buy } = await setupPlayer(t);
  for (const code of SEASON_RETIRED_PACKAGE_CODES) {
    await assert.rejects(buy(code), (error: unknown) => error instanceof AppError && error.statusCode === 400);
  }
  assert.equal(await prisma.order.count({ where: { userId: user.id } }), 0);
});

test("pedido pendente criado antes da troca e honrado com o RC e o preco gravados no pedido", async (t) => {
  // Recria o estado pre-deploy: royal_coin_31500 ativo com os valores antigos.
  const legacy = await prisma.storePackage.findUniqueOrThrow({ where: { code: "royal_coin_31500" } });
  assert.equal(legacy.upAmount, 31500);
  await prisma.storePackage.update({ where: { id: legacy.id }, data: { isActive: true } });
  t.after(() => prisma.storePackage.update({ where: { id: legacy.id }, data: { isActive: false } }));

  const { user, remote, buy } = await setupPlayer(t);
  const result = await buy("royal_coin_31500");
  assert.equal(result.statusCode, 201);
  assert.equal(result.body.order.rewardAmount, 31500);

  // Deploy: a migration desativa o pacote antigo (o novo e royal_coin_32000).
  await prisma.storePackage.update({ where: { id: legacy.id }, data: { isActive: false } });

  // Compra nova no pacote de R$ 300 nunca reaproveita o Pix antigo de 31.500.
  const fresh = await buy("royal_coin_32000");
  assert.notEqual(fresh.body.order.id, result.body.order.id);
  assert.equal(fresh.body.reusedExistingCharge, false);
  assert.equal(fresh.body.order.rewardAmount, 32000);

  // O Pix antigo, pago depois do deploy, credita o valor gravado no pedido.
  await payAndAssertCredit(user.id, remote, result.body.order.id, 30000, 31500);
});

test("card do painel: meta da Escala e o limite do ultimo rank visivel (30.000 com 7 ranks)", async (t) => {
  const { user } = await setupPlayer(t);
  const previousLimit = env.REWARD_SCALE_VISIBLE_TIERS_LIMIT;
  t.after(() => { env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = previousLimit; });
  env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = 7;
  assert.equal((await dashboardRepository.getUserApSummary(user.id)).scaleGoalPoints, 30000);
  env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = 6;
  assert.equal((await dashboardRepository.getUserApSummary(user.id)).scaleGoalPoints, 23000);
});
