import { randomBytes } from "node:crypto";

import { Prisma, type Order, type Payment } from "@prisma/client";
import { z } from "zod";

import { sessionCookieName } from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import {
  addHours,
  addMinutes,
  getHeaderValue,
  hashRequest,
  idempotencyKeySchema
} from "../idempotency/idempotency.utils.js";
import {
  BATTLE_PASS_PREMIUM_DUPLICATE_PAYMENT_REASON,
  BATTLE_PASS_PREMIUM_REWARD_TYPE
} from "../battle-pass/battle-pass.logic.js";
import { lockBattlePassPremiumPurchaseTx } from "../battle-pass/battle-pass-premium-lock.js";
import { normalizeFinanceRevenueSource } from "../dashboard/finance.service.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import {
  findBlockingManualCredits,
  lockManualCreditAccount,
  MANUAL_CREDIT_BLOCK_REASON,
  ManualCreditBlockedError
} from "./manual-credit-guard.js";
import { getPaymentProvider, getPaymentProviderForStoredPayment } from "../payments/payment-provider.factory.js";
import type { PixCharge } from "../payments/payment-provider.types.js";
import { userRewardCycleService } from "../rewards/reward-cycle.service.js";
import { storePackageService } from "../store/store.service.js";
import { couponsService, type CouponPricing } from "../coupons/coupons.service.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { autoReconcileWooviOrder } from "./woovi-auto-reconcile.js";
import { couponPreviewSchema, createOrderSchema, type CreateOrderInput } from "./orders.schemas.js";
import { tryWithPixPurchaseLock, withPixPurchaseLock } from "./pix-purchase-lock.js";

type RequestInfo = AuditRequestInfo & {
  method?: string;
  path?: string;
};

type RoyalCoinPurchaseOrder = {
  userId: string;
  packageCode: string;
  packageName: string;
  rewardType: string;
  rewardAmount: number;
  metadata: unknown;
  payment: { amountCents: number } | null;
  user: { email: string; gameAccounts: { gameLogin: string }[] };
};

export type RoyalCoinPurchaseTotal = {
  userId: string;
  userEmail: string;
  gameLogin: string | null;
  totalRoyalCoin: number;
  totalAmountCentsPaid: number;
};

// Funcao pura: agrega uma lista de pedidos (ja filtrados por status pago +
// pagamento aprovado) em totais por usuario, mantendo apenas os que sao de
// Royal Coin. Separada da consulta ao banco para ser testavel sem mockar o Prisma.
export function aggregateRoyalCoinPurchaseTotals(
  orders: RoyalCoinPurchaseOrder[]
): RoyalCoinPurchaseTotal[] {
  const totalsByUser = new Map<
    string,
    { userEmail: string; gameLogin: string | null; totalRoyalCoin: number; totalAmountCentsPaid: number }
  >();

  for (const order of orders) {
    if (normalizeFinanceRevenueSource(order) !== "ROYAL_COIN") {
      continue;
    }

    const existing = totalsByUser.get(order.userId) ?? {
      userEmail: order.user.email,
      gameLogin: order.user.gameAccounts[0]?.gameLogin ?? null,
      totalRoyalCoin: 0,
      totalAmountCentsPaid: 0
    };

    existing.totalRoyalCoin += order.rewardAmount;
    existing.totalAmountCentsPaid += order.payment?.amountCents ?? 0;

    totalsByUser.set(order.userId, existing);
  }

  return Array.from(totalsByUser.entries())
    .map(([userId, totals]) => ({ userId, ...totals }))
    .sort((a, b) => b.totalRoyalCoin - a.totalRoyalCoin);
}

type ApprovePaymentInput = {
  paymentId: string;
  providerPaymentId?: string | null;
  providerEventId?: string | null;
  rawProviderStatus?: string | null;
  providerPayloadHash?: string | null;
  requestId?: string | null;
  metadata?: Prisma.InputJsonValue;
  // Auditorias de credito manual que o operador declarou nao se referirem ao pedido.
  acknowledgedManualCreditAuditIds?: string[];
};

type ReversePaymentInput = {
  paymentId: string;
  kind: "refund" | "chargeback";
  providerEventId: string;
  rawProviderStatus: string;
  providerPayloadHash: string;
  requestId?: string | null;
  metadata?: Prisma.InputJsonValue;
};

const orderCreateScope = "order_create";
// Two read-only lookups at a time keep historical reconciliation bounded
// without flooding Woovi. Leave time for creating the new charge before the
// frontend's 35-second POST timeout; an unfinished scan must fail closed.
const pixReconciliationBatchSize = 2;
const pixReconciliationBudgetMs = 20_000;
// Order.status values that count as genuinely paid. Used to fail closed: a pending
// order must never expose paidAt to the user panel, even if data ever diverged.
const paidOrderStatuses = new Set(["paid", "fulfilled"]);
const approvablePaymentStatuses = new Set(["pending", "processing", "expired", "approved_held"]);
const approvableOrderStatuses = new Set(["pending_payment", "expired", "approved_held"]);
const simulateApprovedPaymentSchema = z.object({
  orderNumber: z.string().trim().min(1).max(64)
});

// Charset for the random suffix: unambiguous uppercase letters + digits (no 0/O/1/I)
// so support/admin can read order numbers aloud without confusion. 32 chars => each
// byte maps via `% 32` without modulo bias (256 is an exact multiple of 32).
const orderNumberAlphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
const orderNumberRandomLength = 6;
const orderNumberMaxAttempts = 5;

// Non-sequential order number: SU-{timestamp_base36}-{random}.
// Example: SU-LMK2J1A-A8X3F2. The timestamp keeps rough chronological ordering for
// support, while the crypto-random suffix prevents enumeration/guessing of other
// orders. This stays the externalReference used to reconcile provider webhooks.
function buildOrderNumber(now = new Date()) {
  const timestamp = now.getTime().toString(36).toUpperCase();
  const bytes = randomBytes(orderNumberRandomLength);
  let random = "";
  for (let i = 0; i < orderNumberRandomLength; i += 1) {
    random += orderNumberAlphabet[(bytes[i] ?? 0) % orderNumberAlphabet.length];
  }

  return `SU-${timestamp}-${random}`;
}

// Generate an order number guaranteed unique against the DB. The unique constraint
// is the real guard against collisions; this just retries a few times so we don't
// surface a constraint error for the (astronomically rare) random clash.
async function generateUniqueOrderNumber(tx: Prisma.TransactionClient, now = new Date()) {
  for (let attempt = 0; attempt < orderNumberMaxAttempts; attempt += 1) {
    const candidate = buildOrderNumber(now);
    const existing = await tx.order.findUnique({
      where: { orderNumber: candidate },
      select: { id: true }
    });
    if (!existing) {
      return candidate;
    }
  }

  throw new AppError(
    500,
    "INTERNAL_SERVER_ERROR",
    "Nao foi possivel gerar um numero de pedido unico. Tente novamente."
  );
}

function toIsoDate(value: Date | null) {
  return value ? value.toISOString() : null;
}

function formatCurrencyFromCents(amountCents: number, currency = "BRL") {
  return new Intl.NumberFormat("pt-BR", {
    currency,
    style: "currency"
  }).format(amountCents / 100);
}

function getPackageCode(input: CreateOrderInput) {
  return input.packageCode ?? input.packageId ?? "";
}

export function buildCreateOrderResponse(
  order: {
    id: string;
    orderNumber: string;
    status: string;
    packageCode: string;
    packageName: string;
    amountCents: number;
    currency: string;
    rewardType: string;
    rewardAmount: number;
    originalAmountCents?: number | null;
    discountCents?: number;
    expiresAt: Date | null;
    createdAt: Date;
  },
  payment: {
    id: string;
    status: string;
    provider: string;
    amountCents: number;
    currency: string;
    createdAt: Date;
  },
  pix?: {
    status?: string | null;
    pixCopiaECola?: string | null;
    qrCodeImage?: string | null;
    expiresAt?: Date | null;
    unavailableReason?: string | null;
  },
  reusedExistingCharge = false
) {
  return {
    order: {
      id: order.id,
      orderNumber: order.orderNumber,
      status: order.status,
      packageCode: order.packageCode,
      packageName: order.packageName,
      amountCents: order.amountCents,
      currency: order.currency,
      rewardType: order.rewardType,
      rewardAmount: order.rewardAmount,
      // Valores calculados pelo backend; o frontend so os exibe.
      originalAmountCents: order.originalAmountCents ?? null,
      discountCents: order.discountCents ?? 0,
      expiresAt: toIsoDate(order.expiresAt),
      createdAt: order.createdAt.toISOString()
    },
    payment: {
      id: payment.id,
      status: payment.status,
      provider: payment.provider,
      amountCents: payment.amountCents,
      currency: payment.currency,
      createdAt: payment.createdAt.toISOString()
    },
    reusedExistingCharge,
    pix: {
      status: pix?.status ?? payment.status,
      pixCopiaECola: pix?.pixCopiaECola ?? null,
      qrCodeImage: pix?.qrCodeImage ?? null,
      expiresAt: toIsoDate(pix && "expiresAt" in pix ? pix.expiresAt ?? null : order.expiresAt),
      unavailableReason: pix?.unavailableReason ?? null
    }
  };
}

function buildOrderSummary(order: {
  id: string;
  orderNumber: string;
  status: string;
  packageCode: string;
  packageName: string;
  amountCents: number;
  currency: string;
  rewardAmount: number;
  originalAmountCents: number | null;
  discountCents: number;
  createdAt: Date;
  paidAt: Date | null;
  expiresAt: Date | null;
  payment: {
    status: string;
    provider: string;
  } | null;
}) {
  return {
    id: order.id,
    orderNumber: order.orderNumber,
    packageCode: order.packageCode,
    packageName: order.packageName,
    apAmount: order.rewardAmount,
    priceCents: order.amountCents,
    formattedPrice: formatCurrencyFromCents(order.amountCents, order.currency),
    originalPriceCents: order.originalAmountCents,
    discountCents: order.discountCents,
    currency: order.currency,
    status: order.status,
    createdAt: order.createdAt.toISOString(),
    expiresAt: toIsoDate(order.expiresAt),
    // Fail closed: only surface paidAt when the order itself is in a paid status.
    paidAt: paidOrderStatuses.has(order.status) ? toIsoDate(order.paidAt) : null,
    paymentProvider: order.payment?.provider ?? null,
    paymentStatus: order.payment?.status ?? null
  };
}

function isCreateOrderResponse(value: unknown): value is ReturnType<typeof buildCreateOrderResponse> {
  return Boolean(value && typeof value === "object" && "order" in value && "payment" in value);
}

type CreateOrderResult = {
  statusCode: number;
  body: ReturnType<typeof buildCreateOrderResponse>;
};

// Result of Phase A (the short DB-only transaction): the pending Order + Payment are
// already committed, along with the idempotency record, before any provider call runs.
// `reused` marks that an earlier attempt's order (which never got a Pix charge) is
// being retried instead of creating a duplicate (Option B).
type PendingOrderContext = {
  idempotencyId: string;
  reused: boolean;
  order: Order;
  payment: Payment;
};

type SimulateApprovedPaymentResult = {
  ok: true;
  orderStatus: "paid";
  message: string;
};

function isUniqueConstraintError(error: unknown) {
  return (
    error instanceof Prisma.PrismaClientKnownRequestError &&
    error.code === "P2002"
  );
}

export function assertWooviChargeIdentity(order: Order, payment: Payment, charge: PixCharge) {
  if (charge.provider !== "woovi" || charge.metadata?.correlationIDFromProvider !== true ||
      charge.providerPaymentId !== order.id ||
      (payment.providerPaymentId && payment.providerPaymentId !== charge.providerPaymentId) ||
      (payment.providerTxid && payment.providerTxid !== charge.txid) ||
      charge.amountCents !== order.amountCents || charge.currency !== order.currency ||
      payment.amountCents !== order.amountCents || payment.currency !== order.currency) {
    throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix anterior. Tente novamente mais tarde.");
  }
}

// Falha na criacao da cobranca com prova de que NENHUMA cobranca existe na Woovi:
// recusada antes da chamada (configuracao/validacao) ou recusada pela Woovi (4xx/429).
// Timeout, erro de rede e 5xx sao ambiguos e ficam de fora (fail closed).
const definitivePixCreationFailureCodes = new Set(["WOOVI_NOT_CONFIGURED", "BAD_REQUEST", "WOOVI_RATE_LIMITED", "WOOVI_CHARGE_REJECTED"]);

export function isDefinitivePixCreationFailure(error: unknown) {
  return error instanceof AppError && definitivePixCreationFailureCodes.has(error.code);
}

// Pedido sem cobranca registrada so e consultado na Woovi depois deste prazo: uma
// criacao ambigua (timeout) ja teria aparecido pelo correlationID.
export const CHARGELESS_ORDER_SETTLE_MS = 2 * 60 * 1000;

export type ChargelessResolution =
  | "closed" | "pending" | "approved" | "not_resolved" | "skipped";

function effectivePixExpiry(charge: PixCharge, payment: Payment, order: Order) {
  if (charge.expiresAt) return charge.expiresAt;
  // An old local fallback is not evidence that an ACTIVE Woovi charge expired.
  const local = payment.expiresAt ?? order.expiresAt;
  return local && local.getTime() > Date.now() ? local : null;
}

export class OrdersService {
  constructor(private readonly reconciliationBudgetMs = pixReconciliationBudgetMs) {}

  async createOrder(
    input: unknown,
    cookies: Record<string, string | undefined>,
    idempotencyKeyHeader: string | string[] | undefined,
    requestInfo: RequestInfo = {}
  ): Promise<CreateOrderResult> {
    const parsed = createOrderSchema.parse(input);
    const user = await authService.getCurrentUser(cookies[sessionCookieName], requestInfo);
    await authService.requireVerifiedUser(user, requestInfo);
    const storePackage = await storePackageService.findActivePackageByCode(getPackageCode(parsed));
    if (!storePackage) return this.createOrderUnderLock(input, cookies, idempotencyKeyHeader, requestInfo);
    // O valor final (com cupom) entra na chave: e a mesma chave usada por openCurrentUserPix
    // (amountCents do pedido). Cupom invalido: createOrderUnderLock recusa e audita sem criar nada.
    let pricing: CouponPricing;
    try {
      pricing = await couponsService.priceStorePackage(user.id, storePackage, parsed.couponCode);
    } catch (error) {
      if (error instanceof AppError && error.code.startsWith("COUPON_")) {
        return this.createOrderUnderLock(input, cookies, idempotencyKeyHeader, requestInfo);
      }
      throw error;
    }
    // Reserva presa em pedido sem cobranca (criacao ambigua) e resolvida antes de reservar.
    if (pricing.couponId) await this.resolveChargelessCouponOrders({ userId: user.id, couponId: pricing.couponId }, requestInfo);
    const provider = getPaymentProvider().provider;
    const key = [user.id, storePackage.code, pricing.amountCents, storePackage.currency, provider].join(":");
    return withPixPurchaseLock(key, () => this.createOrderUnderLock(input, cookies, idempotencyKeyHeader, requestInfo));
  }

  // Previa do cupom para a loja. So leitura: nao reserva nada. Os valores exibidos vem
  // daqui; a criacao do pedido recalcula tudo e e a unica fonte do valor cobrado.
  async previewCoupon(input: unknown, cookies: Record<string, string | undefined>, requestInfo: RequestInfo = {}) {
    const parsed = couponPreviewSchema.parse(input);
    const user = await authService.getCurrentUser(cookies[sessionCookieName], requestInfo);
    await authService.requireVerifiedUser(user, requestInfo);
    const storePackage = await storePackageService.findActivePackageByCode(parsed.packageCode);
    if (!storePackage) throw new AppError(400, "BAD_REQUEST", "Pacote invalido.");
    const coupon = await prisma.coupon.findUnique({ where: { code: parsed.couponCode }, select: { id: true } });
    if (coupon) await this.resolveChargelessCouponOrders({ userId: user.id, couponId: coupon.id }, requestInfo);
    const pricing = await couponsService.previewForPackage(user.id, storePackage, parsed.couponCode);
    return {
      packageCode: storePackage.code,
      couponCode: pricing.couponCode,
      discountPercent: pricing.discountPercent,
      originalAmountCents: pricing.originalAmountCents,
      discountCents: pricing.discountCents,
      amountCents: pricing.amountCents,
      currency: pricing.currency
    };
  }

  private async createOrderUnderLock(
    input: unknown,
    cookies: Record<string, string | undefined>,
    idempotencyKeyHeader: string | string[] | undefined,
    requestInfo: RequestInfo = {},
    retryOnRace = true
  ): Promise<CreateOrderResult> {
    const parsedInput = createOrderSchema.parse(input) satisfies CreateOrderInput;
    const idempotencyKey = idempotencyKeySchema.parse(getHeaderValue(idempotencyKeyHeader));
    const user = await authService.getCurrentUser(cookies[sessionCookieName], requestInfo);
    await authService.requireVerifiedUser(user, requestInfo);
    const packageCode = getPackageCode(parsedInput);
    const storePackage = await storePackageService.findActivePackageByCode(packageCode);

    if (!storePackage) {
      await recordPaymentAudit(prisma, {
        actorType: "user",
        actorId: user.id,
        eventType: "ORDER_CREATE_FAILED",
        entityType: "order",
        userId: user.id,
        idempotencyKey,
        requestInfo,
        success: false,
        reason: "unknown_package"
      });
      throw new AppError(400, "BAD_REQUEST", "Pacote invalido.");
    }

    let pricing: CouponPricing;
    try {
      pricing = await couponsService.priceStorePackage(user.id, storePackage, parsedInput.couponCode);
    } catch (error) {
      if (error instanceof AppError && error.code.startsWith("COUPON_")) {
        await recordPaymentAudit(prisma, {
          actorType: "user", actorId: user.id, eventType: "ORDER_CREATE_FAILED", entityType: "order",
          userId: user.id, idempotencyKey, requestInfo, success: false, reason: error.code.toLowerCase(),
          metadata: { packageCode: storePackage.code }
        });
      }
      throw error;
    }

    const requestHash = hashRequest({
      scope: orderCreateScope,
      userId: user.id,
      method: requestInfo.method ?? "POST",
      path: requestInfo.path ?? "/orders",
      body: parsedInput
    });
    const existingIdempotency = await prisma.idempotencyKey.findUnique({
      where: {
        scope_key: {
          scope: orderCreateScope,
          key: idempotencyKey
        }
      }
    });

    if (existingIdempotency) {
      if (
        existingIdempotency.userId !== user.id ||
        existingIdempotency.requestHash !== requestHash
      ) {
        await recordPaymentAudit(prisma, {
          actorType: "user",
          actorId: user.id,
          eventType: "ORDER_CREATE_IDEMPOTENCY_CONFLICT",
          entityType: "idempotency_key",
          entityId: existingIdempotency.id,
          userId: user.id,
          idempotencyKey,
          requestInfo,
          success: false,
          reason: "request_hash_mismatch"
        });
        throw new AppError(409, "CONFLICT", "Idempotency-Key reutilizada com dados diferentes.");
      }

      if (
        existingIdempotency.status === "succeeded" &&
        existingIdempotency.responseStatus &&
        isCreateOrderResponse(existingIdempotency.responseBody)
      ) {
        await recordPaymentAudit(prisma, {
          actorType: "user",
          actorId: user.id,
          eventType: "ORDER_CREATE_IDEMPOTENCY_REPLAY",
          entityType: "idempotency_key",
          entityId: existingIdempotency.id,
          userId: user.id,
          idempotencyKey,
          requestInfo,
          success: true,
          reason: "same_request_replayed"
        });

        return {
          statusCode: existingIdempotency.responseStatus,
          body: existingIdempotency.responseBody
        };
      }

      throw new AppError(409, "CONFLICT", "Pedido ainda esta em processamento.");
    }

    const existingCharge = await this.reuseExistingPixCharge(user.id, storePackage, pricing, requestInfo);
    if (existingCharge) {
      await prisma.idempotencyKey.create({ data: {
        scope: orderCreateScope, key: idempotencyKey, userId: user.id,
        requestMethod: requestInfo.method ?? "POST", requestPath: requestInfo.path ?? "/orders",
        requestHash, status: "succeeded", responseStatus: existingCharge.statusCode,
        responseBody: existingCharge.body, expiresAt: addHours(new Date(), 24)
      } });
      return existingCharge;
    }

    // Phase A: a short DB-only transaction that persists the pending Order + Payment
    // (or reuses an earlier order whose Pix charge was never generated) together with
    // the idempotency record. No external call runs inside the transaction, so a slow
    // The provider can no longer stall the request or hold a DB connection open.
    let context: PendingOrderContext;

    try {
      context = await this.createPendingOrderContext({
        user,
        storePackage,
        pricing,
        idempotencyKey,
        requestHash,
        requestInfo
      });
    } catch (error) {
      if (retryOnRace && isUniqueConstraintError(error)) {
        return this.createOrderUnderLock(input, cookies, idempotencyKeyHeader, requestInfo, false);
      }

      throw error;
    }

    // Phase B: call the selected provider OUTSIDE the transaction, then finalize.
    return this.attachPixChargeToOrder({
      context,
      user,
      idempotencyKey,
      requestInfo
    });
  }

  private async reuseExistingPixCharge(
    userId: string,
    storePackage: { code: string; priceCents: number; currency: string },
    pricing: CouponPricing,
    requestInfo: RequestInfo
  ): Promise<CreateOrderResult | null> {
    const startedAt = Date.now();
    const deadlineAt = startedAt + this.reconciliationBudgetMs;
    const provider = getPaymentProvider();
    const candidates = await prisma.order.findMany({
      where: {
        // Cobranca com cupom nunca serve para pedido sem cupom e vice-versa.
        userId, packageCode: storePackage.code, amountCents: pricing.amountCents,
        couponId: pricing.couponId, discountCents: pricing.discountCents,
        currency: storePackage.currency, status: { in: ["pending_payment", "expired"] },
        payment: { is: {
          provider: provider.provider, amountCents: pricing.amountCents, currency: storePackage.currency,
          status: { in: ["pending", "processing"] },
          OR: [{ providerPaymentId: { not: null } }, { providerTxid: { not: null } }]
        } }
      },
      include: { payment: true }, orderBy: { createdAt: "desc" }
    });
    for (let index = 0; index < candidates.length;) {
      const remainingMs = deadlineAt - Date.now();
      if (remainingMs <= 0) {
        throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar todas as cobrancas Pix anteriores. Tente novamente mais tarde.");
      }
      // The newest charge is the most likely to be ACTIVE. Query it alone so
      // its Pix can be returned without waiting for an unrelated older charge.
      const batch = candidates.slice(index, index + (index === 0 ? 1 : pixReconciliationBatchSize));
      index += batch.length;
      if (!provider.isEnabled()) throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix anterior. Tente novamente mais tarde.");
      let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
      const deadlineReached = new Promise<null>(resolve => {
        timeoutHandle = setTimeout(() => resolve(null), remainingMs);
      });
      const pendingLookups = Promise.allSettled(batch.map(async order => {
        if (!order.payment) return null;
        const charge = await provider.getPixCharge({
          providerPaymentId: order.payment.providerPaymentId,
          txid: order.payment.providerTxid,
          timeoutMs: remainingMs
        });
        assertWooviChargeIdentity(order, order.payment, charge);
        if (["expired", "cancelled", "failed"].includes(charge.status)) {
          const payment = order.payment;
          await prisma.$transaction(async tx => {
            await tx.payment.updateMany({ where: { id: payment.id, status: { in: ["pending", "processing", "expired"] } },
              data: { status: charge.status, rawProviderStatus: charge.statusDetail ?? charge.status } });
            const closed = await tx.order.updateMany({ where: { id: order.id, status: { in: ["pending_payment", "expired"] } },
              data: { status: charge.status } });
            if (closed.count > 0) await couponsService.releaseForOrder(tx, order.id);
          });
        }
        return charge;
      }));
      let lookups: Awaited<typeof pendingLookups> | null;
      try {
        lookups = await Promise.race([pendingLookups, deadlineReached]);
      } finally {
        if (timeoutHandle) clearTimeout(timeoutHandle);
      }
      if (!lookups || Date.now() >= deadlineAt) {
        throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar todas as cobrancas Pix anteriores. Tente novamente mais tarde.");
      }
      for (let offset = 0; offset < batch.length; offset++) {
        const order = batch[offset]!;
        const payment = order.payment;
        if (!payment) continue;
        const lookup = lookups[offset]!;
        if (lookup.status === "rejected" || !lookup.value) {
          throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix anterior. Tente novamente mais tarde.");
        }
        const charge = lookup.value;
        if (["expired", "cancelled", "failed"].includes(charge.status)) continue;
        if (charge.status === "approved" && (charge.statusDetail ?? "").toUpperCase() === "COMPLETED") {
          const remainingForApprovalMs = deadlineAt - Date.now();
          if (remainingForApprovalMs <= 0) throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix anterior. Tente novamente mais tarde.");
          const outcome = await autoReconcileWooviOrder(order, "user_status_poll", input => this.approvePaymentFromVerifiedWebhook(input), requestInfo.requestId ?? undefined, remainingForApprovalMs);
          if (Date.now() >= deadlineAt) throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix anterior. Tente novamente mais tarde.");
          if (outcome.kind !== "approved") {
            throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Pagamento anterior requer verificacao. Tente novamente mais tarde.");
          }
          const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true } });
          return { statusCode: 200, body: buildCreateOrderResponse(updated, updated.payment!, {
            status: updated.payment?.status, unavailableReason: "Pagamento ja confirmado."
          }) };
        }
        if (charge.status === "pending") {
          if (charge.expiresAt && charge.expiresAt.getTime() <= Date.now()) {
            throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "A validade da cobranca Pix requer nova confirmacao. Tente novamente mais tarde.");
          }
          if (!charge.pixCopiaECola && !charge.qrCodeImage && !payment.pixCopyPaste && !payment.qrCodeData) {
            throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Cobranca ativa sem dados Pix disponiveis. Tente novamente mais tarde.");
          }
          const expiresAt = effectivePixExpiry(charge, payment, order);
          const updated = await prisma.$transaction(async tx => {
            const updatedPayment = await tx.payment.update({ where: { id: payment.id }, data: {
              status: "pending", rawProviderStatus: charge.statusDetail ?? charge.status,
              expiresAt, pixCopyPaste: charge.pixCopiaECola ?? payment.pixCopyPaste,
              qrCodeData: charge.qrCodeImage ?? payment.qrCodeData
            } });
            const updatedOrder = await tx.order.update({ where: { id: order.id }, data: { status: "pending_payment", expiresAt } });
            await recordPaymentAudit(tx, { actorType: "user", actorId: userId,
              eventType: "ORDER_EXISTING_PIX_REUSED", entityType: "order", entityId: order.id,
              userId, orderId: order.id, paymentId: payment.id, requestInfo, success: true,
              metadata: { orderNumber: order.orderNumber, packageCode: order.packageCode,
                provider: payment.provider, expiresAt: toIsoDate(expiresAt) } });
            return { updatedOrder, updatedPayment };
          });
          if (Date.now() >= deadlineAt) throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix anterior. Tente novamente mais tarde.");
          return { statusCode: 200, body: buildCreateOrderResponse(updated.updatedOrder, updated.updatedPayment, {
            status: "pending", pixCopiaECola: updated.updatedPayment.pixCopyPaste,
            qrCodeImage: updated.updatedPayment.qrCodeData, expiresAt
          }, true) };
        }
        throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix anterior. Tente novamente mais tarde.");
      }
    }
    if (Date.now() >= deadlineAt) {
      throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar todas as cobrancas Pix anteriores. Tente novamente mais tarde.");
    }
    return null;
  }

  // Phase A. Creates the idempotency record plus, unless a reusable pending order
  // exists, a fresh pending Order + Payment. Runs entirely against the database.
  private async createPendingOrderContext(params: {
    user: { id: string };
    storePackage: {
      code: string;
      name: string;
      priceCents: number;
      currency: string;
      upAmount: number;
    };
    pricing: CouponPricing;
    idempotencyKey: string;
    requestHash: string;
    requestInfo: RequestInfo;
  }): Promise<PendingOrderContext> {
    const { user, storePackage, pricing, idempotencyKey, requestHash, requestInfo } = params;
    const now = new Date();
    const selectedProvider = getPaymentProvider();
    // Option B: an earlier attempt may have created the order but never obtained a Pix
    // charge (provider failed/timed out), leaving payment.providerPaymentId null. Reuse
    // the most recent such order for the same package/price instead of duplicating it.
    const reusableOrder = await prisma.order.findFirst({
      where: {
        userId: user.id,
        packageCode: storePackage.code,
        amountCents: pricing.amountCents,
        couponId: pricing.couponId,
        discountCents: pricing.discountCents,
        currency: storePackage.currency,
        status: "pending_payment",
        // Pedido com cupom so e reaproveitado enquanto a reserva dele seguir ativa.
        ...(pricing.couponId ? { couponRedemption: { is: { status: "reserved" } } } : {}),
        payment: {
          is: {
            provider: selectedProvider.provider,
            providerPaymentId: null,
            providerTxid: null
          }
        }
      },
      orderBy: {
        createdAt: "desc"
      },
      include: {
        payment: true
      }
    });

    return prisma.$transaction(async (tx) => {
      const idempotency = await tx.idempotencyKey.create({
        data: {
          scope: orderCreateScope,
          key: idempotencyKey,
          userId: user.id,
          requestMethod: requestInfo.method ?? "POST",
          requestPath: requestInfo.path ?? "/orders",
          requestHash,
          status: "processing",
          lockedUntil: addMinutes(now, 5),
          expiresAt: addHours(now, 24)
        }
      });

      if (reusableOrder?.payment) {
        const refreshedOrder = await tx.order.update({ where: { id: reusableOrder.id }, data: { expiresAt: addMinutes(now, 30) } });
        await recordPaymentAudit(tx, {
          actorType: "user",
          actorId: user.id,
          eventType: "ORDER_PIX_CHARGE_RETRY",
          entityType: "order",
          entityId: reusableOrder.id,
          userId: user.id,
          orderId: reusableOrder.id,
          paymentId: reusableOrder.payment.id,
          idempotencyKey,
          requestInfo,
          success: true,
          reason: "reuse_pending_order",
          metadata: {
            idempotencyId: idempotency.id
          }
        });

        return {
          idempotencyId: idempotency.id,
          reused: true,
          order: refreshedOrder,
          payment: reusableOrder.payment
        };
      }

      const orderNumber = await generateUniqueOrderNumber(tx, now);
      const order = await tx.order.create({
        data: {
          userId: user.id,
          orderNumber,
          status: "pending_payment",
          packageCode: storePackage.code,
          packageName: storePackage.name,
          amountCents: pricing.amountCents,
          originalAmountCents: pricing.originalAmountCents,
          discountCents: pricing.discountCents,
          couponId: pricing.couponId,
          currency: storePackage.currency,
          rewardType: "AP",
          rewardAmount: storePackage.upAmount,
          expiresAt: addMinutes(now, 30),
          metadata: {
            source: "frontend_order_create",
            revenueSource: "ROYAL_COIN"
          }
        }
      });
      const payment = await tx.payment.create({
        data: {
          orderId: order.id,
          userId: user.id,
          status: "pending",
          provider: selectedProvider.provider,
          amountCents: pricing.amountCents,
          currency: storePackage.currency
        }
      });
      // Reserva do cupom na mesma transacao do pedido: falhou a reserva, nada e criado.
      if (pricing.couponId) {
        await couponsService.reserveForOrderTx(tx, {
          couponId: pricing.couponId, userId: user.id, orderId: order.id, discountCents: pricing.discountCents
        });
      }
      const orderWithPayment = await tx.order.update({
        where: {
          id: order.id
        },
        data: {
          paymentId: payment.id
        }
      });

      await tx.paymentAuditLog.createMany({
        data: [
          {
            actorType: "user",
            actorId: user.id,
            eventType: "ORDER_CREATED_PENDING_PAYMENT",
            entityType: "order",
            entityId: order.id,
            userId: user.id,
            orderId: order.id,
            paymentId: payment.id,
            idempotencyKey,
            requestId: requestInfo.requestId ?? null,
            ipAddress: requestInfo.ip ?? null,
            userAgent: requestInfo.userAgent ?? null,
            success: true,
            metadata: {
              packageCode: storePackage.code,
              idempotencyId: idempotency.id,
              couponCode: pricing.couponCode,
              originalAmountCents: pricing.originalAmountCents,
              discountCents: pricing.discountCents
            }
          },
          {
            actorType: "system",
            eventType: "PAYMENT_CREATED_PENDING",
            entityType: "payment",
            entityId: payment.id,
            userId: user.id,
            orderId: order.id,
            paymentId: payment.id,
            idempotencyKey,
            requestId: requestInfo.requestId ?? null,
            ipAddress: requestInfo.ip ?? null,
            userAgent: requestInfo.userAgent ?? null,
            success: true,
            metadata: {
              provider: payment.provider,
              amountCents: payment.amountCents,
              currency: payment.currency
            }
          }
        ]
      });

      return {
        idempotencyId: idempotency.id,
        reused: false,
        order: orderWithPayment,
        payment
      };
    });
  }

  // Phase B. Calls the configured provider outside the transaction.
  // On success the charge is persisted and the idempotency record is completed; on
  // failure the order stays pending (reusable) and the idempotency record is released.
  private async attachPixChargeToOrder(params: {
    context: PendingOrderContext;
    user: { id: string; email: string; name: string };
    idempotencyKey: string;
    requestInfo: RequestInfo;
  }): Promise<CreateOrderResult> {
    const { context, user, idempotencyKey, requestInfo } = params;
    const { order } = context;

    const provider = getPaymentProvider();
    let pixPayment: PixCharge | null;

    try {
      pixPayment = null;
      if (context.reused) {
        try {
          const existing = await provider.getPixCharge({ providerPaymentId: order.id });
          assertWooviChargeIdentity(order, context.payment, existing);
          if (existing.status === "pending" && existing.expiresAt && existing.expiresAt.getTime() <= Date.now()) {
            throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "A validade da cobranca Pix requer nova confirmacao. Tente novamente mais tarde.");
          }
          if (existing.status === "pending" || (existing.status === "approved" && existing.statusDetail?.toUpperCase() === "COMPLETED")) {
            pixPayment = existing;
          } else if (["expired", "cancelled", "failed"].includes(existing.status)) {
            await prisma.$transaction([
              prisma.order.update({ where: { id: order.id }, data: { status: existing.status } }),
              prisma.payment.update({ where: { id: context.payment.id }, data: { status: existing.status } }),
              couponsService.releaseForOrder(prisma, order.id)
            ]);
            throw new AppError(409, "PIX_UNAVAILABLE", "Cobranca anterior encerrada. Tente novamente para gerar outro Pix.");
          } else {
            throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix anterior. Tente novamente mais tarde.");
          }
        } catch (error) {
          if (!(error instanceof AppError && error.code === "WOOVI_CHARGE_NOT_FOUND")) throw error;
        }
      }
      pixPayment ??= await provider.createPixCharge({
        paymentId: context.payment.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        amountCents: order.amountCents,
        currency: order.currency,
        payerEmail: user.email,
        payerName: user.name,
        existingCustomerId: null,
        expiresAt: order.expiresAt,
        idempotencyKey
      });
    } catch (error) {
      // Order remains pending_payment with no charge, so the next attempt reuses it
      // (Option B). Release the idempotency record instead of leaving it "processing".
      await this.markPixChargeFailed({
        context,
        idempotencyKey,
        requestInfo,
        error
      });
      // Falha definitiva numa primeira tentativa: nenhuma cobranca existe, entao o pedido
      // e encerrado e o cupom liberado na mesma transacao (o jogador pode tentar de novo).
      // Pedido reaproveitado pode ter tido uma tentativa ambigua antes: fica pendente
      // para a reconciliacao consultar a Woovi pelo correlationID.
      if (!context.reused && isDefinitivePixCreationFailure(error)) {
        await this.closeOrderWithoutCharge(context.order.id, `pix_charge_rejected:${(error as AppError).code}`, requestInfo);
      }

      throw error;
    }

    const result = await this.finalizePendingOrder({
      context,
      pixPayment,
      requestInfo
    });
    if (pixPayment?.status === "approved" && pixPayment.statusDetail?.toUpperCase() === "COMPLETED") {
      const fresh = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true } });
      const outcome = await autoReconcileWooviOrder(fresh, "user_status_poll", input => this.approvePaymentFromVerifiedWebhook(input), requestInfo.requestId ?? undefined);
      if (outcome.kind !== "approved") throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Pagamento anterior requer verificacao.");
      const updated = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true } });
      return { statusCode: 200, body: buildCreateOrderResponse(updated, updated.payment!) };
    }
    return result;
  }

  // Encerra um pedido que comprovadamente nao tem cobranca na Woovi e libera a reserva
  // do cupom, tudo na mesma transacao. So age se o pedido ainda esta pendente e sem
  // identificador de cobranca (nunca fecha algo que a Woovi possa confirmar).
  private async closeOrderWithoutCharge(orderId: string, reason: string, requestInfo: RequestInfo = {}) {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${orderId}::uuid FOR UPDATE`;
      const order = await tx.order.findUnique({ where: { id: orderId }, include: { payment: true } });
      const payment = order?.payment;
      if (!order || !payment || order.status !== "pending_payment" || payment.status !== "pending" ||
          payment.providerPaymentId || payment.providerTxid) {
        return false;
      }
      await tx.payment.update({ where: { id: payment.id }, data: { status: "failed", failureReason: reason } });
      await tx.order.update({ where: { id: order.id }, data: { status: "failed", cancelledAt: now } });
      const released = await couponsService.releaseForOrder(tx, order.id);
      await recordPaymentAudit(tx, {
        actorType: "system", eventType: "ORDER_CLOSED_WITHOUT_PIX_CHARGE", entityType: "order",
        entityId: order.id, userId: order.userId, orderId: order.id, paymentId: payment.id,
        requestInfo, success: true, reason,
        metadata: { couponReleased: released.count > 0 }
      });
      return true;
    });
  }

  // Pedidos com cupom reservado e sem cobranca registrada (criacao ambigua): consulta a
  // Woovi pelo correlationID (= order.id) e resolve. Usado sob demanda (loja) e pelo cron.
  // Qualquer duvida (Woovi indisponivel, divergencia, lock ocupado) mantem a reserva.
  async resolveChargelessCouponOrders(
    filter: { userId?: string; couponId?: string; limit?: number } = {},
    requestInfo: RequestInfo = {}
  ) {
    const reservations = await prisma.couponRedemption.findMany({
      where: {
        status: "reserved",
        ...(filter.userId ? { userId: filter.userId } : {}),
        ...(filter.couponId ? { couponId: filter.couponId } : {}),
        order: {
          status: "pending_payment",
          createdAt: { lte: new Date(Date.now() - CHARGELESS_ORDER_SETTLE_MS) },
          payment: { is: { status: "pending", providerPaymentId: null, providerTxid: null } }
        }
      },
      include: { order: { include: { payment: true } } },
      orderBy: { createdAt: "asc" },
      take: filter.limit ?? 10
    });
    const results: Array<{ orderId: string; resolution: ChargelessResolution }> = [];
    for (const { order } of reservations) {
      const payment = order.payment!;
      const key = [order.userId, order.packageCode, order.amountCents, order.currency, payment.provider].join(":");
      const resolution = await tryWithPixPurchaseLock(key, () => this.resolveChargelessOrder(order.id, requestInfo));
      results.push({ orderId: order.id, resolution: resolution ?? "skipped" });
    }
    return results;
  }

  private async resolveChargelessOrder(orderId: string, requestInfo: RequestInfo): Promise<ChargelessResolution> {
    const order = await prisma.order.findUnique({ where: { id: orderId }, include: { payment: true } });
    const payment = order?.payment;
    if (!order || !payment || order.status !== "pending_payment" || payment.status !== "pending" ||
        payment.providerPaymentId || payment.providerTxid) {
      return "skipped";
    }
    const provider = getPaymentProviderForStoredPayment(payment.provider);
    if (!provider?.isEnabled()) return "not_resolved";
    let charge: PixCharge;
    try {
      charge = await provider.getPixCharge({ providerPaymentId: order.id });
    } catch (error) {
      if (error instanceof AppError && error.code === "WOOVI_CHARGE_NOT_FOUND") {
        return (await this.closeOrderWithoutCharge(order.id, "pix_charge_never_created", requestInfo)) ? "closed" : "skipped";
      }
      return "not_resolved";
    }
    try {
      assertWooviChargeIdentity(order, payment, charge);
    } catch {
      await recordPaymentAudit(prisma, {
        actorType: "system", eventType: "CHARGELESS_ORDER_CHARGE_MISMATCH", entityType: "order",
        entityId: order.id, userId: order.userId, orderId: order.id, paymentId: payment.id,
        requestInfo, success: false, reason: "charge_identity_mismatch"
      });
      return "not_resolved";
    }
    // A cobranca existe: grava os identificadores (o fluxo normal passa a enxergar o pedido).
    const closed = ["expired", "cancelled", "failed"].includes(charge.status);
    await prisma.$transaction(async (tx) => {
      await tx.payment.update({ where: { id: payment.id }, data: {
        providerPaymentId: charge.providerPaymentId, providerTxid: charge.txid,
        pixCopyPaste: charge.pixCopiaECola, qrCodeData: charge.qrCodeImage,
        expiresAt: charge.expiresAt ?? payment.expiresAt,
        rawProviderStatus: charge.statusDetail ?? charge.status,
        ...(closed ? { status: charge.status } : {})
      } });
      if (closed) {
        await tx.order.update({ where: { id: order.id }, data: { status: charge.status } });
        await couponsService.releaseForOrder(tx, order.id);
      }
      await recordPaymentAudit(tx, {
        actorType: "system", eventType: "CHARGELESS_ORDER_CHARGE_FOUND", entityType: "order",
        entityId: order.id, userId: order.userId, orderId: order.id, paymentId: payment.id,
        requestInfo, success: true, reason: charge.statusDetail ?? charge.status
      });
    });
    if (closed) return "closed";
    if (charge.status === "approved" && (charge.statusDetail ?? "").toUpperCase() === "COMPLETED") {
      const fresh = await prisma.order.findUniqueOrThrow({ where: { id: order.id }, include: { payment: true } });
      const outcome = await autoReconcileWooviOrder(fresh, "user_status_poll", input => this.approvePaymentFromVerifiedWebhook(input), requestInfo.requestId ?? undefined);
      return outcome.kind === "approved" ? "approved" : "not_resolved";
    }
    return charge.status === "pending" ? "pending" : "not_resolved";
  }

  private async markPixChargeFailed(params: {
    context: PendingOrderContext;
    idempotencyKey: string;
    requestInfo: RequestInfo;
    error: unknown;
  }) {
    const { context, idempotencyKey, requestInfo, error } = params;
    const reason = error instanceof AppError ? error.code : "provider_charge_failed";

    await recordPaymentAudit(prisma, {
      actorType: "system",
      eventType: "PAYMENT_PROVIDER_CHARGE_FAILED",
      entityType: "payment",
      entityId: context.payment.id,
      userId: context.payment.userId,
      orderId: context.order.id,
      paymentId: context.payment.id,
      idempotencyKey,
      requestInfo,
      success: false,
      reason,
      metadata: {
        reused: context.reused
      }
    });
    await prisma.idempotencyKey.update({
      where: {
        id: context.idempotencyId
      },
      data: {
        status: "failed",
        lockedUntil: null
      }
    });
  }

  // Persists the provider charge (when available) and completes the idempotency record.
  // A null pixPayment means the provider is not configured (dev/no credentials): the order is
  // still returned as created, with an unavailableReason, exactly as before.
  private async finalizePendingOrder(params: {
    context: PendingOrderContext;
    pixPayment: PixCharge | null;
    requestInfo: RequestInfo;
  }): Promise<CreateOrderResult> {
    const { context, pixPayment, requestInfo } = params;

    return prisma.$transaction(async (tx) => {
      const paymentWithProvider = pixPayment
        ? await tx.payment.update({
            where: {
              id: context.payment.id
            },
            data: {
              provider: pixPayment.provider,
              providerPaymentId: pixPayment.providerPaymentId,
              providerTxid: pixPayment.txid,
              providerLocationId: pixPayment.locationId,
              providerEventId: pixPayment.providerTransactionId,
              pixCopyPaste: pixPayment.pixCopiaECola,
              qrCodeData: pixPayment.qrCodeImage,
              expiresAt: pixPayment.expiresAt ?? context.order.expiresAt,
              rawProviderStatus: pixPayment.status,
              providerPayloadHash: hashRequest({
                providerPaymentId: pixPayment.providerPaymentId,
                status: pixPayment.status,
                statusDetail: pixPayment.statusDetail
              })
            }
          })
        : context.payment;
      const orderForResponse = pixPayment
        ? await tx.order.update({
            where: {
              id: context.order.id
            },
            data: {
              expiresAt: pixPayment.expiresAt ?? context.order.expiresAt,
              metadata: {
                source: "frontend_order_create",
                revenueSource: "ROYAL_COIN",
                pixProvider: pixPayment.provider,
                pixProviderPaymentId: pixPayment.providerPaymentId,
                pixProviderTxid: pixPayment.txid,
                pixExpiresAt: toIsoDate(pixPayment.expiresAt)
              }
            }
          })
        : context.order;
      const responseBody = buildCreateOrderResponse(orderForResponse, paymentWithProvider, {
        status: "pending",
        pixCopiaECola: pixPayment?.pixCopiaECola ?? null,
        qrCodeImage: pixPayment?.qrCodeImage ?? null,
        expiresAt: pixPayment?.expiresAt ?? context.order.expiresAt,
        unavailableReason: pixPayment ? null : "Pagamento Pix indisponível no momento."
      });

      await recordPaymentAudit(tx, {
        actorType: "system",
        eventType: pixPayment ? "PAYMENT_PROVIDER_CHARGE_CREATED" : "PAYMENT_PROVIDER_CHARGE_SKIPPED",
        entityType: "payment",
        entityId: context.payment.id,
        userId: context.payment.userId,
        orderId: context.order.id,
        paymentId: context.payment.id,
        requestInfo,
        success: true,
        reason: pixPayment ? null : "provider_unavailable",
        metadata: {
          provider: paymentWithProvider.provider,
          pixPaymentCreated: Boolean(pixPayment),
          providerPaymentId: pixPayment?.providerPaymentId ?? null,
          reused: context.reused
        }
      });
      await tx.idempotencyKey.update({
        where: {
          id: context.idempotencyId
        },
        data: {
          status: "succeeded",
          responseStatus: 201,
          responseBody,
          lockedUntil: null
        }
      });

      return {
        statusCode: 201,
        body: responseBody
      };
    });
  }

  async reversePaymentFromVerifiedWebhook(input: ReversePaymentInput) {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${input.paymentId}::uuid FOR UPDATE`;

      const payment = await tx.payment.findUnique({
        where: { id: input.paymentId },
        include: {
          order: { include: { battlePassEntitlements: true } },
          gameDeliveries: true,
          rewardDeliveries: true
        }
      });
      if (!payment) throw new AppError(404, "NOT_FOUND", "Pagamento nao encontrado.");

      await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${payment.orderId}::uuid FOR UPDATE`;

      const targetStatus = input.kind === "chargeback" || payment.status === "chargeback"
        ? "chargeback"
        : "refunded";
      const alreadyReversed = payment.status === targetStatus && payment.order.status === targetStatus;
      const gameDeliveryStatuses = payment.gameDeliveries.map((delivery) => delivery.status);
      const rewardDeliveryStatuses = payment.rewardDeliveries.map((delivery) => delivery.status);
      const activePremiumEntitlement = payment.order.battlePassEntitlements.some(
        (entitlement) => entitlement.status === "ACTIVE"
      );
      const requiresManualReconciliation =
        gameDeliveryStatuses.some((status) => ["processing", "delivered", "unknown_external_outcome"].includes(status)) ||
        rewardDeliveryStatuses.includes("delivered") ||
        activePremiumEntitlement;

      if (!alreadyReversed) {
        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: targetStatus,
            refundedAt: now,
            providerEventId: input.providerEventId,
            rawProviderStatus: input.rawProviderStatus,
            providerPayloadHash: input.providerPayloadHash,
            failureReason: requiresManualReconciliation
              ? "Estorno confirmado; entrega ja iniciada ou concluida requer reconciliacao manual."
              : "Estorno confirmado antes da entrega."
          }
        });
        await tx.order.update({
          where: { id: payment.orderId },
          data: {
            status: targetStatus,
            cancelledAt: now
          }
        });

        // Bloqueia qualquer entrega que ainda nao chegou ao banco GF. Uma entrega em
        // processamento tem resultado potencialmente ambiguo e vai para reconciliacao.
        await tx.gameDelivery.updateMany({
          where: { paymentId: payment.id, status: { in: ["pending", "failed"] } },
          data: {
            status: "skipped",
            lockedAt: null,
            lastError: `Entrega bloqueada por ${targetStatus} confirmado.`
          }
        });
        await tx.gameDelivery.updateMany({
          where: { paymentId: payment.id, status: "processing" },
          data: {
            status: "unknown_external_outcome",
            lockedAt: null,
            lastError: `Estorno confirmado durante processamento; reconciliacao manual obrigatoria.`
          }
        });
        await tx.rewardDelivery.updateMany({
          where: {
            paymentId: payment.id,
            status: { in: ["pending", "processing", "retry_scheduled", "failed"] }
          },
          data: {
            status: "cancelled",
            cancelledAt: now,
            lockedAt: null,
            nextRetryAt: null,
            lastError: `Entrega cancelada por ${targetStatus} confirmado.`
          }
        });
      }

      await recordPaymentAudit(tx, {
        actorType: "webhook",
        eventType: targetStatus === "chargeback" ? "PAYMENT_CHARGEBACK_CONFIRMED" : "PAYMENT_REFUND_CONFIRMED",
        entityType: "payment",
        entityId: payment.id,
        userId: payment.userId,
        orderId: payment.orderId,
        paymentId: payment.id,
        requestInfo: { requestId: input.requestId ?? undefined },
        success: true,
        reason: requiresManualReconciliation ? "manual_reconciliation_required" : "delivery_blocked",
        metadata: {
          ...(input.metadata && typeof input.metadata === "object" && !Array.isArray(input.metadata)
            ? input.metadata
            : {}),
          targetStatus,
          alreadyReversed,
          requiresManualReconciliation,
          gameDeliveryStatuses,
          rewardDeliveryStatuses,
          activePremiumEntitlement
        }
      });

      return { alreadyReversed, targetStatus, requiresManualReconciliation };
    });
  }

  async approvePaymentFromVerifiedWebhook(input: ApprovePaymentInput) {
    try {
      return await this.approvePaymentInTransaction(input);
    } catch (error) {
      if (error instanceof ManualCreditBlockedError) {
        const payment = await prisma.payment.findUnique({ where: { id: input.paymentId }, select: { userId: true, orderId: true } });
        await recordPaymentAudit(prisma, {
          actorType: "webhook",
          eventType: "PAYMENT_AUTO_APPROVE_BLOCKED_MANUAL_CREDIT",
          entityType: "payment",
          entityId: input.paymentId,
          userId: payment?.userId ?? null,
          orderId: payment?.orderId ?? null,
          paymentId: input.paymentId,
          requestInfo: { requestId: input.requestId ?? undefined },
          success: false,
          reason: MANUAL_CREDIT_BLOCK_REASON,
          metadata: {
            ...(input.metadata && typeof input.metadata === "object" && !Array.isArray(input.metadata) ? input.metadata : {}),
            candidateAuditIds: error.auditIds,
            checkedInsideTransaction: true
          }
        });
      }
      throw error;
    }
  }

  private async approvePaymentInTransaction(input: ApprovePaymentInput) {
    const approval = await prisma.$transaction(async (tx) => {
      const now = new Date();

      await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${input.paymentId}::uuid FOR UPDATE`;

      const payment = await tx.payment.findUnique({
        where: {
          id: input.paymentId
        },
        include: {
          order: true
        }
      });

      if (!payment) {
        throw new AppError(404, "NOT_FOUND", "Pagamento nao encontrado.");
      }

      await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${payment.orderId}::uuid FOR UPDATE`;

      const holdApprovedPayment = async (reason: "user_blocked_or_deleted" | "email_not_verified") => {
        // Dinheiro recebido: o cupom e consumido mesmo com a entrega retida.
        await couponsService.consumeForOrderTx(tx, payment.order, input.requestId);
        const heldPayment = await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: "approved_held",
            providerPaymentId: input.providerPaymentId ?? payment.providerPaymentId,
            providerEventId: input.providerEventId ?? payment.providerEventId,
            approvedAt: now,
            failureReason: reason,
            rawProviderStatus: input.rawProviderStatus ?? payment.rawProviderStatus,
            providerPayloadHash: input.providerPayloadHash ?? payment.providerPayloadHash
          }
        });
        const heldOrder = await tx.order.update({
          where: { id: payment.orderId },
          data: { status: "approved_held", paidAt: now, paymentId: payment.id }
        });
        await recordPaymentAudit(tx, {
          actorType: "webhook",
          eventType: "PAYMENT_APPROVED_HELD",
          entityType: "payment",
          entityId: payment.id,
          userId: payment.userId,
          orderId: payment.orderId,
          paymentId: payment.id,
          requestInfo: { requestId: input.requestId ?? undefined },
          success: true,
          reason,
          metadata: input.metadata
        });
        return {
          alreadyApproved: false,
          held: true as const,
          holdReason: reason,
          order: heldOrder,
          payment: heldPayment
        };
      };

      if (payment.status === "approved") {
        await recordPaymentAudit(tx, {
          actorType: "webhook",
          eventType: "PAYMENT_APPROVE_REPLAY_IGNORED",
          entityType: "payment",
          entityId: payment.id,
          userId: payment.userId,
          orderId: payment.orderId,
          paymentId: payment.id,
          requestInfo: {
            requestId: input.requestId ?? undefined
          },
          success: true,
          reason: "already_approved",
          metadata: input.metadata
        });

        return {
          alreadyApproved: true,
          paymentId: payment.id,
          orderId: payment.orderId
        };
      }

      if (!approvablePaymentStatuses.has(payment.status)) {
        await recordPaymentAudit(tx, {
          actorType: "webhook",
          eventType: "PAYMENT_APPROVE_REJECTED_BY_STATUS",
          entityType: "payment",
          entityId: payment.id,
          userId: payment.userId,
          orderId: payment.orderId,
          paymentId: payment.id,
          requestInfo: {
            requestId: input.requestId ?? undefined
          },
          success: false,
          reason: payment.status,
          metadata: input.metadata
        });
        throw new AppError(409, "CONFLICT", "Pagamento nao pode ser aprovado nesse status.");
      }

      // Trava contra AP em dobro DENTRO da transacao, depois do FOR UPDATE e sob o lock
      // por conta GF compartilhado com POST /admin/game/credit-ap. A checagem feita pelos
      // chamadores antes da transacao continua (resposta rapida), mas so esta e
      // definitiva: um credito manual concluido no meio do caminho e visto aqui.
      if (payment.order.rewardType !== BATTLE_PASS_PREMIUM_REWARD_TYPE) {
        const link = await tx.gameAccount.findFirst({
          where: { userId: payment.userId, status: "linked" },
          select: { gameLogin: true }
        });
        if (link) await lockManualCreditAccount(tx, link.gameLogin);
        const blocking = await findBlockingManualCredits(payment.order, input.acknowledgedManualCreditAuditIds ?? [], tx);
        if (blocking.length > 0) throw new ManualCreditBlockedError(blocking);
      }

      // Verify user is still active before delivering rewards
      const user = await tx.user.findUnique({
        where: { id: payment.userId },
        select: { id: true, status: true, emailVerifiedAt: true }
      });

      if (!user || user.status === "suspended" || user.status === "deleted") {
        return holdApprovedPayment("user_blocked_or_deleted");
      }

      // Defense in depth: order creation already requires a verified email, but
      // re-check here so a payment can never deliver to an unverified account.
      if (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerifiedAt) {
        return holdApprovedPayment("email_not_verified");
      }

      const confirmedAfterLocalExpiry =
        payment.status === "expired" ||
        payment.order.status === "expired" ||
        Boolean(payment.order.expiresAt && payment.order.expiresAt < now);

      // A confirmacao assinada e reconciliada da Woovi e a fonte de verdade sobre o
      // pagamento. A expiracao local controla apenas a UX/geracao do Pix e nunca pode
      // fazer o site ficar com dinheiro confirmado sem honrar a compra.
      if (confirmedAfterLocalExpiry) {
        await recordPaymentAudit(tx, {
          actorType: "webhook",
          eventType: "PAYMENT_APPROVE_LATE_CONFIRMED",
          entityType: "payment",
          entityId: payment.id,
          userId: payment.userId,
          orderId: payment.orderId,
          paymentId: payment.id,
          requestInfo: { requestId: input.requestId ?? undefined },
          success: true,
          reason: "provider_confirmed_after_local_expiry",
          metadata: {
            ...(typeof input.metadata === "object" && input.metadata !== null ? input.metadata : {}),
            expiresAt: payment.order.expiresAt?.toISOString() ?? null,
            previousOrderStatus: payment.order.status,
            previousPaymentStatus: payment.status
          }
        });
      }

      if (
        !approvableOrderStatuses.has(payment.order.status) ||
        payment.amountCents !== payment.order.amountCents ||
        payment.currency !== payment.order.currency ||
        payment.order.rewardAmount <= 0
      ) {
        await recordPaymentAudit(tx, {
          actorType: "webhook",
          eventType: "PAYMENT_APPROVE_REJECTED_BY_INCONSISTENCY",
          entityType: "payment",
          entityId: payment.id,
          userId: payment.userId,
          orderId: payment.orderId,
          paymentId: payment.id,
          requestInfo: {
            requestId: input.requestId ?? undefined
          },
          success: false,
          reason: "payment_order_mismatch",
          metadata: input.metadata
        });
        throw new AppError(409, "CONFLICT", "Pagamento inconsistente com o pedido.");
      }

      // Cupom consumido na mesma transacao da aprovacao (webhook, polling, cron, reconciliacao).
      await couponsService.consumeForOrderTx(tx, payment.order, input.requestId);

      const updatedPayment = await tx.payment.update({
        where: {
          id: payment.id
        },
        data: {
          status: "approved",
          providerPaymentId: input.providerPaymentId ?? payment.providerPaymentId,
          providerEventId: input.providerEventId ?? payment.providerEventId,
          approvedAt: now,
          rawProviderStatus: input.rawProviderStatus ?? payment.rawProviderStatus,
          providerPayloadHash: input.providerPayloadHash ?? payment.providerPayloadHash
        }
      });
      const updatedOrder = await tx.order.update({
        where: {
          id: payment.orderId
        },
        data: {
          status: "paid",
          paidAt: now,
          paymentId: payment.id
        }
      });

      if (payment.order.rewardType === BATTLE_PASS_PREMIUM_REWARD_TYPE) {
        const metadata = payment.order.metadata;
        const seasonId = metadata && typeof metadata === "object" && !Array.isArray(metadata)
          ? (metadata as Record<string, unknown>).battlePassSeasonId
          : null;

        if (typeof seasonId !== "string" || seasonId.length === 0) {
          throw new AppError(
            409,
            "CONFLICT",
            "Pedido do Passe Premium sem temporada associada."
          );
        }

        // Serializa com a criacao de cobrancas e com a aprovacao de outro pedido da
        // mesma conta+temporada (webhook e reconciliacao podem chegar juntos).
        await lockBattlePassPremiumPurchaseTx(tx, payment.userId, seasonId);
        const existingEntitlement = await tx.battlePassEntitlement.findUnique({
          where: { userId_seasonId: { userId: payment.userId, seasonId } }
        });

        // Segundo pedido pago para um Premium ja ativo: o dinheiro foi recebido e o
        // registro financeiro e preservado, mas NAO e uma segunda aquisicao. Nao
        // reativa/reatribui o entitlement, nao concede compensacao e nao estorna
        // automaticamente — fica sinalizado para reconciliacao administrativa.
        if (
          existingEntitlement?.status === "ACTIVE" &&
          existingEntitlement.orderId !== payment.orderId
        ) {
          const duplicatePayment = await tx.payment.update({
            where: { id: payment.id },
            data: { failureReason: BATTLE_PASS_PREMIUM_DUPLICATE_PAYMENT_REASON }
          });
          const baseMetadata = metadata && typeof metadata === "object" && !Array.isArray(metadata)
            ? (metadata as Prisma.JsonObject)
            : {};
          const duplicateOrder = await tx.order.update({
            where: { id: payment.orderId },
            data: {
              metadata: {
                ...baseMetadata,
                duplicatePremiumPayment: true,
                duplicateOfOrderId: existingEntitlement.orderId,
                duplicateDetectedAt: now.toISOString()
              }
            }
          });
          await tx.paymentAuditLog.create({
            data: {
              actorType: "webhook",
              eventType: "PAYMENT_APPROVED",
              entityType: "payment",
              entityId: payment.id,
              userId: payment.userId,
              orderId: payment.orderId,
              paymentId: payment.id,
              requestId: input.requestId ?? null,
              success: true,
              metadata: input.metadata
            }
          });
          await tx.paymentAuditLog.create({
            data: {
              actorType: "system",
              eventType: "BATTLE_PASS_PREMIUM_DUPLICATE_PAYMENT",
              entityType: "payment",
              entityId: payment.id,
              userId: payment.userId,
              orderId: payment.orderId,
              paymentId: payment.id,
              requestId: input.requestId ?? null,
              success: false,
              reason: "manual_reconciliation_required",
              metadata: {
                seasonId,
                activeEntitlementId: existingEntitlement.id,
                activeOrderId: existingEntitlement.orderId,
                duplicateOrderId: payment.orderId,
                duplicatePaymentId: payment.id,
                providerPaymentId: duplicatePayment.providerPaymentId,
                providerTxid: duplicatePayment.providerTxid,
                amountCents: payment.amountCents,
                currency: payment.currency
              }
            }
          });

          return {
            alreadyApproved: false,
            order: duplicateOrder,
            payment: duplicatePayment,
            walletTransaction: null,
            rewardDelivery: null,
            gameDelivery: null,
            progressAdded: false,
            battlePassEntitlement: existingEntitlement,
            duplicatePremiumPayment: true
          };
        }

        // Idempotent by design: a duplicate webhook delivery or a status-poll race
        // hitting this after the FOR UPDATE lock above simply re-sets ACTIVE, it
        // never creates a second row (unique constraint on userId+seasonId).
        const entitlement = await tx.battlePassEntitlement.upsert({
          where: {
            userId_seasonId: {
              userId: payment.userId,
              seasonId
            }
          },
          update: {
            status: "ACTIVE",
            orderId: payment.orderId,
            activatedAt: now
          },
          create: {
            userId: payment.userId,
            seasonId,
            status: "ACTIVE",
            orderId: payment.orderId,
            activatedAt: now
          }
        });

        await tx.paymentAuditLog.create({
          data: {
            actorType: "webhook",
            eventType: "PAYMENT_APPROVED",
            entityType: "payment",
            entityId: payment.id,
            userId: payment.userId,
            orderId: payment.orderId,
            paymentId: payment.id,
            requestId: input.requestId ?? null,
            success: true,
            metadata: input.metadata
          }
        });
        await tx.paymentAuditLog.create({
          data: {
            actorType: "system",
            eventType: "BATTLE_PASS_PREMIUM_ENTITLEMENT_ACTIVATED",
            entityType: "battle_pass_entitlement",
            entityId: entitlement.id,
            userId: payment.userId,
            orderId: payment.orderId,
            paymentId: payment.id,
            requestId: input.requestId ?? null,
            success: true,
            metadata: {
              seasonId,
              entitlementId: entitlement.id
            }
          }
        });

        return {
          alreadyApproved: false,
          order: updatedOrder,
          payment: updatedPayment,
          walletTransaction: null,
          rewardDelivery: null,
          gameDelivery: null,
          progressAdded: false,
          battlePassEntitlement: entitlement
        };
      }

      const walletTransaction = await tx.walletTransaction.create({
        data: {
          userId: payment.userId,
          type: "credit_purchase",
          status: "posted",
          amount: payment.order.rewardAmount,
          currencyType: payment.order.rewardType,
          orderId: payment.orderId,
          paymentId: payment.id,
          sourceType: "payment",
          sourceId: payment.id,
          idempotencyKey: `wallet_credit:${payment.id}`,
          description: "Crédito criado por pagamento aprovado validado por webhook.",
          postedAt: now
        }
      });
      const rewardDelivery = await tx.rewardDelivery.create({
        data: {
          userId: payment.userId,
          orderId: payment.orderId,
          paymentId: payment.id,
          walletTransactionId: walletTransaction.id,
          status: "pending",
          rewardType: payment.order.rewardType,
          rewardAmount: payment.order.rewardAmount,
          idempotencyKey: `reward_delivery:${payment.id}`
        }
      });
      const gameDelivery = await gameDeliveryService.createCreditApDeliveryTx(tx, {
        userId: payment.userId,
        orderId: payment.orderId,
        paymentId: payment.id,
        rewardDeliveryId: rewardDelivery.id,
        apAmount: payment.order.rewardAmount,
        requestInfo: {
          requestId: input.requestId ?? undefined
        }
      });
      await tx.walletTransaction.update({
        where: {
          id: walletTransaction.id
        },
        data: {
          rewardDeliveryId: rewardDelivery.id
        }
      });
      const progressResult = await userRewardCycleService.addProgressFromPaymentTx(tx, {
        userId: payment.userId,
        walletTransactionId: walletTransaction.id,
        paymentId: payment.id,
        orderId: payment.orderId,
        amountUp: payment.order.rewardAmount,
        requestInfo: {
          requestId: input.requestId ?? undefined
        }
      });

      await tx.paymentAuditLog.createMany({
        data: [
          {
            actorType: "webhook",
            eventType: "PAYMENT_APPROVED",
            entityType: "payment",
            entityId: payment.id,
            userId: payment.userId,
            orderId: payment.orderId,
            paymentId: payment.id,
            requestId: input.requestId ?? null,
            success: true,
            metadata: input.metadata
          },
          {
            actorType: "system",
            eventType: "WALLET_CREDIT_POSTED",
            entityType: "wallet_transaction",
            entityId: walletTransaction.id,
            userId: payment.userId,
            orderId: payment.orderId,
            paymentId: payment.id,
            walletTransactionId: walletTransaction.id,
            requestId: input.requestId ?? null,
            success: true,
            metadata: {
              amount: walletTransaction.amount,
              currencyType: walletTransaction.currencyType
            }
          },
          {
            actorType: "system",
            eventType: "REWARD_DELIVERY_PENDING",
            entityType: "reward_delivery",
            entityId: rewardDelivery.id,
            userId: payment.userId,
            orderId: payment.orderId,
            paymentId: payment.id,
            rewardDeliveryId: rewardDelivery.id,
            walletTransactionId: walletTransaction.id,
            requestId: input.requestId ?? null,
            success: true,
            metadata: {
              rewardType: rewardDelivery.rewardType,
              rewardAmount: rewardDelivery.rewardAmount,
              gameDeliveryId: gameDelivery.id,
              gameDeliveryStatus: gameDelivery.status
            }
          }
        ]
      });

      return {
        alreadyApproved: false,
        order: updatedOrder,
        payment: updatedPayment,
        walletTransaction,
        rewardDelivery,
        gameDelivery,
        progressAdded: progressResult.created
      };
    });

    const gameDelivery = "gameDelivery" in approval ? approval.gameDelivery : null;

    if (!approval.alreadyApproved && gameDelivery?.status === "pending") {
      await gameDeliveryService.processDeliveryById(gameDelivery.id, {
        requestId: input.requestId ?? undefined
      });
    }

    return approval;
  }

  async releaseHeldPayment(paymentId: string, requestInfo: RequestInfo = {}) {
    const payment = await prisma.payment.findUnique({ where: { id: paymentId } });
    if (!payment) throw new AppError(404, "NOT_FOUND", "Pagamento nao encontrado.");
    if (payment.status !== "approved_held") {
      throw new AppError(409, "CONFLICT", "Pagamento nao esta aguardando reconciliacao.");
    }
    return this.approvePaymentFromVerifiedWebhook({
      paymentId,
      requestId: requestInfo.requestId,
      metadata: { source: "manual_held_reconciliation" }
    });
  }

  async simulateApprovedPaymentForCurrentUser(
    input: unknown,
    cookies: Record<string, string | undefined>,
    requestInfo: RequestInfo = {}
  ): Promise<SimulateApprovedPaymentResult> {
    const parsedInput = simulateApprovedPaymentSchema.parse(input);
    const user = await authService.getCurrentUser(cookies[sessionCookieName], requestInfo);
    await authService.requireVerifiedUser(user, requestInfo);
    const order = await prisma.order.findFirst({
      where: {
        orderNumber: parsedInput.orderNumber,
        userId: user.id
      },
      include: {
        payment: true
      }
    });

    if (!order) {
      throw new AppError(404, "NOT_FOUND", "Pedido nao encontrado.");
    }

    if (!order.payment) {
      throw new AppError(409, "CONFLICT", "Pedido sem pagamento para simular.");
    }

    if (
      order.status !== "pending_payment" &&
      !(order.status === "paid" && order.payment.status === "approved")
    ) {
      throw new AppError(409, "CONFLICT", "Pedido nao pode ser simulado nesse status.");
    }

    if (
      order.status === "pending_payment" &&
      !approvablePaymentStatuses.has(order.payment.status)
    ) {
      throw new AppError(409, "CONFLICT", "Pagamento nao pode ser simulado nesse status.");
    }

    const providerEventId = `dev_simulated_payment:${order.orderNumber}`;
    const providerPayload = {
      source: "dev_payment_simulator",
      orderId: order.id,
      orderNumber: order.orderNumber,
      paymentId: order.payment.id,
      amountCents: order.amountCents,
      currency: order.currency,
      rewardAmount: order.rewardAmount
    };
    const approval = await this.approvePaymentFromVerifiedWebhook({
      paymentId: order.payment.id,
      providerEventId,
      rawProviderStatus: "processed",
      providerPayloadHash: hashRequest(providerPayload),
      requestId: requestInfo.requestId,
      metadata: {
        ...providerPayload,
        simulatedByUserId: user.id,
        developmentOnly: true
      }
    });

    return {
      ok: true,
      orderStatus: "paid",
      message: approval.alreadyApproved
        ? "Pedido ja processado."
        : "Pagamento simulado com sucesso em ambiente de desenvolvimento."
    };
  }

  async listCurrentUserOrders(
    cookies: Record<string, string | undefined>,
    pagination: { page: number; limit: number } = { page: 1, limit: 20 },
    requestInfo: RequestInfo = {}
  ) {
    const user = await authService.getCurrentUser(cookies[sessionCookieName], requestInfo);
    await authService.requireVerifiedUser(user, requestInfo);
    const where = { userId: user.id };
    const [orders, total] = await Promise.all([
      prisma.order.findMany({
        where,
        orderBy: {
          createdAt: "desc"
        },
        skip: (pagination.page - 1) * pagination.limit,
        take: pagination.limit,
        select: {
          id: true,
          orderNumber: true,
          status: true,
          packageCode: true,
          packageName: true,
          amountCents: true,
          currency: true,
          rewardAmount: true,
          originalAmountCents: true,
          discountCents: true,
          createdAt: true,
          paidAt: true,
          expiresAt: true,
          payment: {
            select: {
              status: true,
              provider: true
            }
          }
        }
      }),
      prisma.order.count({ where })
    ]);

    return {
      orders: orders.map(buildOrderSummary),
      pagination: {
        page: pagination.page,
        limit: pagination.limit,
        total,
        totalPages: Math.ceil(total / pagination.limit)
      }
    };
  }

  async getCurrentUserOrderStatus(
    orderNumber: string,
    cookies: Record<string, string | undefined>,
    requestInfo: RequestInfo = {}
  ) {
    const user = await authService.getCurrentUser(cookies[sessionCookieName], requestInfo);
    await authService.requireVerifiedUser(user, requestInfo);
    const order = await prisma.order.findFirst({
      where: {
        orderNumber,
        userId: user.id
      },
      include: {
        payment: true
      }
    });

    if (!order) {
      throw new AppError(404, "NOT_FOUND", "Pedido não encontrado.");
    }

    if (
      order.status === "pending_payment" &&
      order.payment &&
      (order.payment.providerPaymentId || order.payment.providerTxid)
    ) {
      // Mesmo reconciliador do cron: COMPLETED + identidade + valor + trava de
      // credito manual de AP antes do fluxo oficial de aprovacao.
      await autoReconcileWooviOrder(
        order,
        "user_status_poll",
        (input) => this.approvePaymentFromVerifiedWebhook(input),
        requestInfo.requestId
      );
    }

    const refreshedOrder = await prisma.order.findFirstOrThrow({
      where: {
        orderNumber,
        userId: user.id
      },
      select: {
        id: true,
        orderNumber: true,
        status: true,
        packageCode: true,
        packageName: true,
        amountCents: true,
        currency: true,
        rewardAmount: true,
        originalAmountCents: true,
        discountCents: true,
        createdAt: true,
        paidAt: true,
        expiresAt: true,
        payment: {
          select: {
            status: true,
            provider: true
          }
        }
      }
    });

    return {
      order: buildOrderSummary(refreshedOrder)
    };
  }

  async openCurrentUserPix(
    orderNumber: string,
    cookies: Record<string, string | undefined>,
    requestInfo: RequestInfo = {}
  ) {
    const user = await authService.getCurrentUser(cookies[sessionCookieName], requestInfo);
    await authService.requireVerifiedUser(user, requestInfo);
    const order = await prisma.order.findFirst({ where: { orderNumber, userId: user.id }, include: { payment: true } });
    if (!order) throw new AppError(404, "NOT_FOUND", "Pedido nao encontrado.");
    const payment = order.payment;
    if (!payment) throw new AppError(409, "PIX_UNAVAILABLE", "Pedido sem cobranca Pix.");
    const key = [user.id, order.packageCode, order.amountCents, order.currency, payment.provider].join(":");
    return withPixPurchaseLock(key, async () => {
      const current = await prisma.order.findFirst({ where: { id: order.id, userId: user.id }, include: { payment: true } });
      if (!current?.payment) throw new AppError(404, "NOT_FOUND", "Pedido nao encontrado.");
      const currentPayment = current.payment;
      if (!["pending_payment", "expired"].includes(current.status)) {
        return buildCreateOrderResponse(current, currentPayment);
      }
      if (currentPayment.provider !== "woovi" || (!currentPayment.providerPaymentId && !currentPayment.providerTxid)) {
        throw new AppError(409, "PIX_UNAVAILABLE", "Cobranca Pix indisponivel para este pedido.");
      }
      const provider = getPaymentProviderForStoredPayment(currentPayment.provider);
      if (!provider?.isEnabled()) throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix. Tente novamente mais tarde.");
      let charge: PixCharge;
      try {
        charge = await provider.getPixCharge({ providerPaymentId: currentPayment.providerPaymentId, txid: currentPayment.providerTxid });
      } catch {
        throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix. Tente novamente mais tarde.");
      }
      assertWooviChargeIdentity(current, currentPayment, charge);
      if (charge.status === "approved" && (charge.statusDetail ?? "").toUpperCase() === "COMPLETED") {
        const outcome = await autoReconcileWooviOrder(current, "user_status_poll", input => this.approvePaymentFromVerifiedWebhook(input), requestInfo.requestId ?? undefined);
        if (outcome.kind !== "approved") throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Pagamento requer verificacao. Tente novamente mais tarde.");
        const refreshed = await prisma.order.findUniqueOrThrow({ where: { id: current.id }, include: { payment: true } });
        return buildCreateOrderResponse(refreshed, refreshed.payment!);
      }
      if (charge.status === "pending") {
        if (charge.expiresAt && charge.expiresAt.getTime() <= Date.now()) {
          throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "A validade da cobranca Pix requer nova confirmacao. Tente novamente mais tarde.");
        }
        if (!charge.pixCopiaECola && !charge.qrCodeImage && !currentPayment.pixCopyPaste && !currentPayment.qrCodeData) {
          throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Cobranca ativa sem dados Pix disponiveis. Tente novamente mais tarde.");
        }
        const expiresAt = effectivePixExpiry(charge, currentPayment, current);
        const [updatedOrder, updatedPayment] = await prisma.$transaction([
          prisma.order.update({ where: { id: current.id }, data: { status: "pending_payment", expiresAt } }),
          prisma.payment.update({ where: { id: currentPayment.id }, data: { status: "pending", expiresAt,
            pixCopyPaste: charge.pixCopiaECola ?? currentPayment.pixCopyPaste,
            qrCodeData: charge.qrCodeImage ?? currentPayment.qrCodeData,
            rawProviderStatus: charge.statusDetail ?? charge.status } })
        ]);
        return buildCreateOrderResponse(updatedOrder, updatedPayment, { status: "pending",
          pixCopiaECola: updatedPayment.pixCopyPaste, qrCodeImage: updatedPayment.qrCodeData, expiresAt });
      }
      if (["expired", "cancelled", "failed"].includes(charge.status)) {
        const [updatedOrder, updatedPayment] = await prisma.$transaction([
          prisma.order.update({ where: { id: current.id }, data: { status: charge.status } }),
          prisma.payment.update({ where: { id: currentPayment.id }, data: { status: charge.status,
            rawProviderStatus: charge.statusDetail ?? charge.status } }),
          couponsService.releaseForOrder(prisma, current.id)
        ]);
        return buildCreateOrderResponse(updatedOrder, updatedPayment);
      }
      throw new AppError(503, "PIX_STATUS_UNAVAILABLE", "Nao foi possivel confirmar a cobranca Pix. Tente novamente mais tarde.");
    });
  }

  // [Reembolso 40% do beta] Consulta agregada, somente leitura: total de Royal Coin
  // comprado (rewardAmount) e total em reais efetivamente pago (payment.amountCents)
  // por usuario, considerando apenas pedidos com pagamento aprovado. Nao calcula
  // percentual de reembolso nem credita nada — e so base para o calculo manual do admin.
  async getRoyalCoinPurchaseTotals() {
    const orders = await prisma.order.findMany({
      where: {
        status: { in: ["paid", "fulfilled"] },
        payment: { is: { status: "approved" } }
      },
      select: {
        userId: true,
        packageCode: true,
        packageName: true,
        rewardType: true,
        rewardAmount: true,
        metadata: true,
        payment: { select: { amountCents: true } },
        user: {
          select: {
            email: true,
            gameAccounts: {
              take: 1,
              orderBy: { createdAt: "asc" },
              select: { gameLogin: true }
            }
          }
        }
      }
    });

    return aggregateRoyalCoinPurchaseTotals(orders);
  }
}

export const ordersService = new OrdersService();
