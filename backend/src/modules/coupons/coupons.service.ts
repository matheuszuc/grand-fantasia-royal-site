import type { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { recordPaymentAudit } from "../payments/audit.service.js";

export const COUPON_APPLIES_TO_ROYAL_COIN = "ROYAL_COIN";

type Db = Prisma.TransactionClient | typeof prisma;

export type CouponPricing = {
  couponId: string | null;
  couponCode: string | null;
  discountPercent: number | null;
  originalAmountCents: number | null;
  discountCents: number;
  amountCents: number;
  currency: string;
};

type PricedPackage = { code: string; priceCents: number; currency: string };

export function normalizeCouponCode(code: string) {
  return code.trim().toUpperCase();
}

// Unico calculo de preco com cupom: centavos inteiros, desconto arredondado para baixo
// (a favor da loja), valor final = preco - desconto.
export function computeCouponDiscount(priceCents: number, discountPercent: number) {
  if (!Number.isInteger(priceCents) || priceCents <= 0 || !Number.isInteger(discountPercent) ||
      discountPercent < 1 || discountPercent > 99) {
    throw new AppError(400, "COUPON_NOT_APPLICABLE", "Cupom nao aplicavel a este pacote.");
  }
  const discountCents = Math.floor((priceCents * discountPercent) / 100);
  return { discountCents, finalCents: priceCents - discountCents };
}

function fullPrice(storePackage: PricedPackage): CouponPricing {
  return {
    couponId: null, couponCode: null, discountPercent: null, originalAmountCents: null,
    discountCents: 0, amountCents: storePackage.priceCents, currency: storePackage.currency
  };
}

// Serializa reserva/consumo do mesmo (cupom, conta) dentro da transacao. O indice
// parcial unico continua sendo a garantia final; este lock so evita erro bruto P2002.
export async function lockCouponForUserTx(tx: Prisma.TransactionClient, couponId: string, userId: string) {
  await tx.$queryRaw`SELECT pg_advisory_xact_lock(hashtext('royal_coupon_redemption'), hashtext(${`${couponId}:${userId}`}))::text`;
}

export class CouponsService {
  // Valida o cupom para um pacote de Royal Coin e calcula o preco. Nunca cai para preco
  // cheio quando um codigo foi informado: qualquer problema vira erro.
  async priceStorePackage(
    userId: string,
    storePackage: PricedPackage,
    rawCode: string | undefined,
    options: { db?: Db; now?: Date } = {}
  ): Promise<CouponPricing> {
    if (rawCode === undefined) return fullPrice(storePackage);
    const db = options.db ?? prisma;
    const now = options.now ?? new Date();
    const code = normalizeCouponCode(rawCode);
    const coupon = code ? await db.coupon.findUnique({ where: { code } }) : null;
    if (!coupon) throw new AppError(400, "COUPON_INVALID", "Cupom invalido.");
    if (!coupon.active) throw new AppError(400, "COUPON_INACTIVE", "Cupom inativo.");
    if (now < coupon.validFrom || now >= coupon.validUntil) {
      throw new AppError(400, "COUPON_EXPIRED", "Cupom fora do periodo de validade.");
    }
    if (coupon.appliesTo !== COUPON_APPLIES_TO_ROYAL_COIN || storePackage.currency !== "BRL") {
      throw new AppError(400, "COUPON_NOT_APPLICABLE", "Cupom nao aplicavel a este pacote.");
    }
    const { discountCents, finalCents } = computeCouponDiscount(storePackage.priceCents, coupon.discountPercent);
    if (discountCents <= 0 || finalCents <= 0) {
      throw new AppError(400, "COUPON_NOT_APPLICABLE", "Cupom nao aplicavel a este pacote.");
    }
    const consumed = await db.couponRedemption.findFirst({
      where: { couponId: coupon.id, userId, status: "consumed" }, select: { id: true }
    });
    if (consumed) throw new AppError(409, "COUPON_ALREADY_USED", "Voce ja utilizou este cupom.");
    return {
      couponId: coupon.id, couponCode: coupon.code, discountPercent: coupon.discountPercent,
      originalAmountCents: storePackage.priceCents, discountCents, amountCents: finalCents,
      currency: storePackage.currency
    };
  }

  // Previa para a loja: mesma validacao da criacao do pedido, mais o estado da reserva.
  async previewForPackage(userId: string, storePackage: PricedPackage, rawCode: string) {
    const pricing = await this.priceStorePackage(userId, storePackage, rawCode);
    const reserved = await prisma.couponRedemption.findFirst({
      where: { couponId: pricing.couponId!, userId, status: "reserved" },
      include: { order: { select: { packageCode: true, status: true, amountCents: true } } }
    });
    // Reserva no mesmo pacote/valor e reaproveitada pela criacao do pedido (reuso do Pix).
    if (reserved && !(reserved.order.packageCode === storePackage.code &&
        reserved.order.amountCents === pricing.amountCents &&
        ["pending_payment", "expired"].includes(reserved.order.status))) {
      throw new AppError(409, "COUPON_IN_USE", "Cupom reservado em outro pedido pendente. Pague ou aguarde o Pix expirar.");
    }
    return pricing;
  }

  // Reserva na MESMA transacao que cria o pedido. Recusa se a conta ja tem reserva
  // ativa ou uso consumido deste cupom.
  async reserveForOrderTx(tx: Prisma.TransactionClient, params: {
    couponId: string; userId: string; orderId: string; discountCents: number;
  }) {
    await lockCouponForUserTx(tx, params.couponId, params.userId);
    const active = await tx.couponRedemption.findFirst({
      where: { couponId: params.couponId, userId: params.userId, status: { in: ["reserved", "consumed"] } },
      select: { status: true }
    });
    if (active?.status === "consumed") throw new AppError(409, "COUPON_ALREADY_USED", "Voce ja utilizou este cupom.");
    if (active) throw new AppError(409, "COUPON_IN_USE", "Cupom reservado em outro pedido pendente. Pague ou aguarde o Pix expirar.");
    return tx.couponRedemption.create({ data: {
      couponId: params.couponId, userId: params.userId, orderId: params.orderId,
      status: "reserved", discountCents: params.discountCents
    } });
  }

  // Pagamento aprovado (qualquer caminho). Chamado dentro da transacao da aprovacao.
  // O dinheiro ja foi recebido: este metodo nunca impede a entrega por causa do cupom,
  // exceto quando o pedido com cupom nao tem redemption (inconsistencia -> fail closed).
  async consumeForOrderTx(tx: Prisma.TransactionClient, order: { id: string; userId: string; couponId: string | null }, requestId?: string | null) {
    if (!order.couponId) return null;
    await lockCouponForUserTx(tx, order.couponId, order.userId);
    const redemption = await tx.couponRedemption.findUnique({ where: { orderId: order.id } });
    if (!redemption || redemption.couponId !== order.couponId || redemption.userId !== order.userId) {
      throw new AppError(409, "CONFLICT", "Pedido com cupom sem reserva correspondente.");
    }
    if (redemption.status === "consumed") return redemption;
    if (redemption.status === "released") {
      // Pix confirmado como expirado e depois pago (confirmacao tardia). Recupera o uso
      // se a conta nao tiver outro uso ativo; senao honra o pagamento e sinaliza.
      const other = await tx.couponRedemption.findFirst({
        where: { couponId: order.couponId, userId: order.userId, status: { in: ["reserved", "consumed"] }, id: { not: redemption.id } },
        select: { id: true, orderId: true, status: true }
      });
      if (other) {
        await recordPaymentAudit(tx, {
          actorType: "system", eventType: "COUPON_LATE_APPROVAL_CONFLICT", entityType: "coupon_redemption",
          entityId: redemption.id, userId: order.userId, orderId: order.id,
          requestInfo: { requestId: requestId ?? undefined }, success: false,
          reason: "manual_reconciliation_required",
          metadata: { couponId: order.couponId, otherRedemptionId: other.id, otherOrderId: other.orderId, otherStatus: other.status }
        });
        return redemption;
      }
    }
    const now = new Date();
    return tx.couponRedemption.update({
      where: { id: redemption.id },
      data: { status: "consumed", consumedAt: now, releasedAt: null }
    });
  }

  // Pix confirmado pela Woovi como EXPIRED/CANCELLED/FAILED: o cupom volta a ficar livre.
  releaseForOrder(db: Db, orderId: string) {
    return db.couponRedemption.updateMany({
      where: { orderId, status: "reserved" },
      data: { status: "released", releasedAt: new Date() }
    });
  }
}

export const couponsService = new CouponsService();
