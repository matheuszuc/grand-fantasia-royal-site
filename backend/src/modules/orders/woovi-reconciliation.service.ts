import { Prisma, type Order, type Payment } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { BATTLE_PASS_PREMIUM_REWARD_TYPE } from "../battle-pass/battle-pass.logic.js";
import { hashRequest } from "../idempotency/idempotency.utils.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { getPaymentProviderForStoredPayment } from "../payments/payment-provider.factory.js";
import type { PixCharge } from "../payments/payment-provider.types.js";
import { userRewardCycleService } from "../rewards/reward-cycle.service.js";
import { ordersService } from "./orders.service.js";

// Reconciliacao ADMINISTRATIVA de um pedido Woovi cujo webhook nao chegou.
//
// Dois caminhos, deliberadamente separados:
// - reconcileNormal: Woovi COMPLETED -> fluxo oficial approvePaymentFromVerifiedWebhook
//   (carteira, RewardDelivery, GameDelivery CREDIT_AP, Escala).
// - reconcileManualDelivery: o AP JA foi creditado a mao via /admin/game/credit-ap.
//   Registra o pagamento, a carteira, um RewardDelivery TERMINAL e a Escala, mas NUNCA
//   cria GameDelivery (o AP ja existe no jogo). Exige o ID exato da auditoria
//   ADMIN_GAME_CREDIT_AP, que so pode ser consumida por UM pedido.
//
// Em ambos, a unica fonte de verdade financeira e uma consulta autenticada a Woovi
// feita na hora: status COMPLETED, correlationID ecoado = Order.id, transactionID
// informado pelo operador, valor e moeda.

export const ADMIN_RECONCILED_EVENT = "ADMIN_WOOVI_PAYMENT_RECONCILED";
export const ADMIN_RECONCILED_MANUAL_EVENT = "ADMIN_WOOVI_PAYMENT_RECONCILED_MANUAL_DELIVERY";
export const MANUAL_CREDIT_AUDIT_EVENT = "ADMIN_GAME_CREDIT_AP";
// Linha em idempotency_keys (unique scope+key, expiresAt null = nunca expurgada) que
// amarra uma auditoria de credito manual a um unico pedido.
export const MANUAL_CREDIT_CLAIM_SCOPE = "manual_credit_audit_claim";

const MANUAL_APPROVABLE_PAYMENT_STATUSES = new Set(["pending", "processing", "expired"]);
const MANUAL_APPROVABLE_ORDER_STATUSES = new Set(["pending_payment", "expired"]);

type OrderWithPayment = Order & { payment: Payment | null };

export type ReconcileActor = {
  actorId: string | null;
  requestInfo: AuditRequestInfo;
};

export type VerifiedWooviCharge = {
  charge: PixCharge;
  transactionId: string;
};

export type ManualCreditCandidate = {
  auditId: string;
  accountName: string;
  apAmount: number;
  createdAt: Date;
  matchesRewardAmount: boolean;
  claimedByOrderId: string | null;
};

function readObject(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function normalizeLogin(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

function isUniqueError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function conflict(message: string): never {
  throw new AppError(409, "CONFLICT", message);
}

export class WooviReconciliationService {
  async findOrder(orderNumber: string): Promise<OrderWithPayment & { payment: Payment }> {
    const order = await prisma.order.findUnique({ where: { orderNumber }, include: { payment: true } });
    if (!order) throw new AppError(404, "NOT_FOUND", "Pedido nao encontrado.");
    if (!order.payment) conflict("Pedido sem pagamento.");
    if (order.payment.provider !== "woovi") conflict("Pedido nao e da Woovi.");
    if (order.payment.orderId !== order.id) conflict("Pagamento nao pertence ao pedido.");
    return order as OrderWithPayment & { payment: Payment };
  }

  // Consulta autenticada a Woovi e valida TUDO antes de qualquer escrita. Falha fechada:
  // ACTIVE, EXPIRED, desconhecido, valor/moeda/ID divergentes -> nenhuma aprovacao.
  async verifyCompletedCharge(order: OrderWithPayment & { payment: Payment }, expectedTransactionId: string): Promise<VerifiedWooviCharge> {
    const payment = order.payment;
    const provider = getPaymentProviderForStoredPayment(payment.provider);
    if (!provider?.isEnabled()) {
      throw new AppError(503, "WOOVI_NOT_CONFIGURED", "Woovi indisponivel para reconciliacao.");
    }

    // correlationID da cobranca = Order.id (definido na criacao).
    const charge = await provider.getPixCharge({ providerPaymentId: payment.providerPaymentId ?? order.id });
    const failures: string[] = [];
    if ((charge.statusDetail ?? "").toUpperCase() !== "COMPLETED" || charge.status !== "approved") {
      failures.push(`status_${(charge.statusDetail ?? charge.status).toString().toLowerCase()}`);
    }
    if (charge.metadata?.correlationIDFromProvider !== true || charge.providerPaymentId !== order.id) {
      failures.push("correlation_mismatch");
    }
    if (!charge.txid || charge.txid !== expectedTransactionId) failures.push("transaction_mismatch");
    if (payment.providerTxid && payment.providerTxid !== charge.txid) failures.push("stored_transaction_mismatch");
    if (charge.amountCents !== order.amountCents || payment.amountCents !== order.amountCents) failures.push("amount_mismatch");
    if (charge.currency !== "BRL" || order.currency !== "BRL" || payment.currency !== "BRL") failures.push("currency_mismatch");

    if (failures.length > 0) {
      throw new AppError(409, "CONFLICT", `Cobranca Woovi nao confirmada para reconciliacao: ${failures.join(", ")}.`);
    }
    return { charge, transactionId: charge.txid! };
  }

  // Somente leitura: estado local + consulta ao vivo na Woovi, para o operador conferir
  // status e transactionID antes de escolher o caminho de reconciliacao. Sem escrita.
  async inspect(orderNumber: string) {
    const order = await this.findOrder(orderNumber);
    const payment = order.payment;
    const link = await prisma.gameAccount.findFirst({ where: { userId: order.userId, status: "linked" }, select: { gameLogin: true } });
    const local = {
      orderNumber: order.orderNumber,
      orderId: order.id,
      orderStatus: order.status,
      paymentId: payment.id,
      paymentStatus: payment.status,
      amountCents: order.amountCents,
      currency: order.currency,
      rewardAmount: order.rewardAmount,
      rewardType: order.rewardType,
      createdAt: order.createdAt,
      storedTransactionId: payment.providerTxid,
      gameLogin: link?.gameLogin ?? null
    };
    const provider = getPaymentProviderForStoredPayment(payment.provider);
    if (!provider?.isEnabled()) return { local, woovi: null, wooviError: "WOOVI_NOT_CONFIGURED" };
    try {
      const charge = await provider.getPixCharge({ providerPaymentId: payment.providerPaymentId ?? order.id });
      return {
        local,
        woovi: {
          status: charge.statusDetail,
          normalizedStatus: charge.status,
          correlationID: charge.providerPaymentId,
          correlationIDFromProvider: charge.metadata?.correlationIDFromProvider === true,
          transactionID: charge.txid,
          amountCents: charge.amountCents,
          currency: charge.currency,
          matchesOrder: charge.providerPaymentId === order.id && charge.amountCents === order.amountCents && charge.currency === order.currency
        },
        wooviError: null
      };
    } catch (error) {
      return { local, woovi: null, wooviError: error instanceof AppError ? error.code : "WOOVI_REQUEST_FAILED" };
    }
  }

  // Auditorias ADMIN_GAME_CREDIT_AP bem-sucedidas para a conta GF vinculada ao dono do
  // pedido, criadas depois do pedido. Somente leitura: o operador escolhe o ID.
  async listManualCreditCandidates(orderNumber: string) {
    const order = await this.findOrder(orderNumber);
    const link = await prisma.gameAccount.findFirst({
      where: { userId: order.userId, status: "linked" },
      select: { gameLogin: true }
    });
    if (!link) return { orderNumber, gameLogin: null, rewardAmount: order.rewardAmount, candidates: [] as ManualCreditCandidate[] };

    const audits = await prisma.paymentAuditLog.findMany({
      where: { eventType: MANUAL_CREDIT_AUDIT_EVENT, success: true, createdAt: { gte: order.createdAt } },
      orderBy: { createdAt: "asc" },
      take: 500
    });
    const matching = audits.filter((audit) => normalizeLogin(readObject(audit.metadata).accountName) === normalizeLogin(link.gameLogin));
    const claims = matching.length > 0
      ? await prisma.idempotencyKey.findMany({
          where: { scope: MANUAL_CREDIT_CLAIM_SCOPE, key: { in: matching.map((audit) => audit.id) } }
        })
      : [];
    const claimByAudit = new Map(claims.map((claim) => [claim.key, readObject(claim.responseBody).orderId]));

    return {
      orderNumber,
      gameLogin: link.gameLogin,
      rewardAmount: order.rewardAmount,
      candidates: matching.map((audit): ManualCreditCandidate => {
        const metadata = readObject(audit.metadata);
        const apAmount = typeof metadata.apAmount === "number" ? metadata.apAmount : 0;
        const claimedBy = claimByAudit.get(audit.id);
        return {
          auditId: audit.id,
          accountName: String(metadata.accountName ?? ""),
          apAmount,
          createdAt: audit.createdAt,
          matchesRewardAmount: apAmount === order.rewardAmount,
          claimedByOrderId: typeof claimedBy === "string" ? claimedBy : null
        };
      })
    };
  }

  async reconcileNormal(input: {
    orderNumber: string;
    expectedTransactionId: string;
    acknowledgedManualCreditAuditIds?: string[];
  } & ReconcileActor) {
    const order = await this.findOrder(input.orderNumber);
    if (order.payment.status === "approved") {
      return { alreadyApproved: true, orderNumber: order.orderNumber, paymentId: order.payment.id };
    }

    // Trava contra AP em dobro: se existe um credito manual compativel com este pedido,
    // o caminho normal criaria um segundo CREDIT_AP. O operador precisa usar
    // reconcile-manual-delivery ou declarar explicitamente cada auditoria como nao relacionada.
    if (order.rewardType !== BATTLE_PASS_PREMIUM_REWARD_TYPE) {
      const { candidates } = await this.listManualCreditCandidates(order.orderNumber);
      const unacknowledged = candidates.filter(
        (candidate) => candidate.matchesRewardAmount && !candidate.claimedByOrderId
          && !(input.acknowledgedManualCreditAuditIds ?? []).includes(candidate.auditId)
      );
      if (unacknowledged.length > 0) {
        await recordPaymentAudit(prisma, {
          actorType: "admin_future",
          actorId: input.actorId,
          eventType: ADMIN_RECONCILED_EVENT,
          entityType: "payment",
          entityId: order.payment.id,
          userId: order.userId,
          orderId: order.id,
          paymentId: order.payment.id,
          requestInfo: input.requestInfo,
          success: false,
          reason: "manual_credit_candidate_exists",
          metadata: { orderNumber: order.orderNumber, candidateAuditIds: unacknowledged.map((c) => c.auditId) }
        });
        conflict(
          "Existe credito manual de AP compativel com este pedido. Use reconcile-manual-delivery "
          + "ou confirme em acknowledgedManualCreditAuditIds que ele nao se refere a este pedido."
        );
      }
    }

    const verified = await this.verifyCompletedCharge(order, input.expectedTransactionId).catch(async (error: unknown) => {
      await this.auditFailure(ADMIN_RECONCILED_EVENT, order, input, error);
      throw error;
    });

    const result = await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId: order.payment.id,
      providerPaymentId: verified.charge.providerPaymentId,
      providerEventId: `admin_reconcile:${verified.transactionId}`,
      rawProviderStatus: verified.charge.statusDetail ?? verified.charge.status,
      providerPayloadHash: hashRequest({ correlationID: verified.charge.providerPaymentId, transactionID: verified.transactionId, value: verified.charge.amountCents }),
      requestId: input.requestInfo.requestId,
      metadata: this.safeMetadata(order, verified, { source: "admin_woovi_reconciliation", deliveryMode: "normal" })
    });

    const held = "held" in result && result.held === true;
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId: input.actorId,
      eventType: ADMIN_RECONCILED_EVENT,
      entityType: "payment",
      entityId: order.payment.id,
      userId: order.userId,
      orderId: order.id,
      paymentId: order.payment.id,
      requestInfo: input.requestInfo,
      success: true,
      reason: result.alreadyApproved ? "already_approved" : held ? "approved_held" : null,
      metadata: this.safeMetadata(order, verified, { deliveryMode: "normal" })
    });

    return {
      alreadyApproved: result.alreadyApproved,
      held,
      orderNumber: order.orderNumber,
      paymentId: order.payment.id,
      gameDeliveryId: "gameDelivery" in result ? result.gameDelivery?.id ?? null : null
    };
  }

  async reconcileManualDelivery(input: {
    orderNumber: string;
    expectedTransactionId: string;
    manualCreditAuditId: string;
  } & ReconcileActor) {
    const order = await this.findOrder(input.orderNumber);
    if (order.rewardType === BATTLE_PASS_PREMIUM_REWARD_TYPE) conflict("Pedido do Passe Premium nao entrega AP.");

    // Replay: mesma auditoria ja consumida por este pedido -> nada a fazer.
    const existingClaim = await prisma.idempotencyKey.findUnique({
      where: { scope_key: { scope: MANUAL_CREDIT_CLAIM_SCOPE, key: input.manualCreditAuditId } }
    });
    const claimedOrderId = readObject(existingClaim?.responseBody).orderId;
    if (existingClaim && claimedOrderId === order.id && order.payment.status === "approved") {
      return { alreadyApproved: true, orderNumber: order.orderNumber, paymentId: order.payment.id };
    }
    if (existingClaim && claimedOrderId !== order.id) conflict("Auditoria de credito manual ja usada em outro pedido.");

    const verified = await this.verifyCompletedCharge(order, input.expectedTransactionId).catch(async (error: unknown) => {
      await this.auditFailure(ADMIN_RECONCILED_MANUAL_EVENT, order, input, error);
      throw error;
    });

    try {
      return await prisma.$transaction(async (tx) => {
        const now = new Date();
        await tx.$queryRaw`SELECT "id" FROM "payments" WHERE "id" = ${order.payment.id}::uuid FOR UPDATE`;
        await tx.$queryRaw`SELECT "id" FROM "orders" WHERE "id" = ${order.id}::uuid FOR UPDATE`;
        const payment = await tx.payment.findUniqueOrThrow({ where: { id: order.payment.id }, include: { order: true } });

        const claim = await tx.idempotencyKey.findUnique({
          where: { scope_key: { scope: MANUAL_CREDIT_CLAIM_SCOPE, key: input.manualCreditAuditId } }
        });
        if (claim) {
          if (readObject(claim.responseBody).orderId === order.id && payment.status === "approved") {
            return { alreadyApproved: true, orderNumber: order.orderNumber, paymentId: payment.id };
          }
          conflict("Auditoria de credito manual ja usada em outro pedido.");
        }
        if (payment.status === "approved") conflict("Pagamento ja aprovado por outro fluxo; nada foi alterado.");
        if (!MANUAL_APPROVABLE_PAYMENT_STATUSES.has(payment.status) || !MANUAL_APPROVABLE_ORDER_STATUSES.has(payment.order.status)) {
          conflict(`Status nao reconciliavel: payment=${payment.status}, order=${payment.order.status}.`);
        }
        if (payment.amountCents !== payment.order.amountCents || payment.order.rewardAmount <= 0) {
          conflict("Pagamento inconsistente com o pedido.");
        }

        const user = await tx.user.findUnique({ where: { id: payment.userId }, select: { status: true, emailVerifiedAt: true } });
        if (!user || user.status === "suspended" || user.status === "deleted") conflict("Usuario bloqueado ou removido.");
        if (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerifiedAt) conflict("Usuario sem e-mail verificado.");

        const link = await tx.gameAccount.findFirst({ where: { userId: payment.userId, status: "linked" }, select: { gameLogin: true } });
        if (!link) conflict("Usuario sem conta do jogo vinculada.");

        const audit = await tx.paymentAuditLog.findUnique({ where: { id: input.manualCreditAuditId } });
        if (!audit) conflict("Auditoria de credito manual nao encontrada.");
        const auditMetadata = readObject(audit.metadata);
        if (audit.eventType !== MANUAL_CREDIT_AUDIT_EVENT) conflict("Auditoria nao e ADMIN_GAME_CREDIT_AP.");
        if (!audit.success) conflict("Auditoria de credito manual nao foi bem-sucedida.");
        if (normalizeLogin(auditMetadata.accountName) !== normalizeLogin(link.gameLogin)) {
          conflict("Conta da auditoria diverge da conta do jogo vinculada ao pedido.");
        }
        if (auditMetadata.apAmount !== payment.order.rewardAmount) conflict("AP da auditoria diverge do rewardAmount do pedido.");
        if (audit.createdAt < payment.order.createdAt || audit.createdAt > now) {
          conflict("Auditoria de credito manual fora da janela do pedido.");
        }

        // Unique(scope,key): um segundo pedido tentando a mesma auditoria falha aqui.
        await tx.idempotencyKey.create({
          data: {
            scope: MANUAL_CREDIT_CLAIM_SCOPE,
            key: audit.id,
            userId: payment.userId,
            requestMethod: "POST",
            requestPath: "/admin/orders/:orderNumber/reconcile-manual-delivery",
            requestHash: hashRequest({ orderId: order.id, auditId: audit.id }),
            status: "succeeded",
            responseStatus: 200,
            responseBody: { orderId: order.id, paymentId: payment.id },
            expiresAt: null
          }
        });

        await tx.payment.update({
          where: { id: payment.id },
          data: {
            status: "approved",
            approvedAt: now,
            providerPaymentId: verified.charge.providerPaymentId,
            providerTxid: payment.providerTxid ?? verified.transactionId,
            providerEventId: `admin_reconcile_manual:${verified.transactionId}`,
            rawProviderStatus: verified.charge.statusDetail ?? verified.charge.status
          }
        });
        await tx.order.update({ where: { id: order.id }, data: { status: "paid", paidAt: now, paymentId: payment.id } });

        // Mesmas chaves do fluxo normal: impossivel coexistir com uma aprovacao normal.
        const walletTransaction = await tx.walletTransaction.create({
          data: {
            userId: payment.userId,
            type: "credit_purchase",
            status: "posted",
            amount: payment.order.rewardAmount,
            currencyType: payment.order.rewardType,
            orderId: order.id,
            paymentId: payment.id,
            sourceType: "payment",
            sourceId: payment.id,
            idempotencyKey: `wallet_credit:${payment.id}`,
            description: "Crédito de pagamento Woovi reconciliado; AP já entregue manualmente.",
            postedAt: now
          }
        });
        const rewardDelivery = await tx.rewardDelivery.create({
          data: {
            userId: payment.userId,
            orderId: order.id,
            paymentId: payment.id,
            walletTransactionId: walletTransaction.id,
            status: "delivered",
            deliveredAt: now,
            rewardType: payment.order.rewardType,
            rewardAmount: payment.order.rewardAmount,
            idempotencyKey: `reward_delivery:${payment.id}`,
            lastError: null
          }
        });
        await tx.walletTransaction.update({ where: { id: walletTransaction.id }, data: { rewardDeliveryId: rewardDelivery.id } });
        const progress = await userRewardCycleService.addProgressFromPaymentTx(tx, {
          userId: payment.userId,
          walletTransactionId: walletTransaction.id,
          paymentId: payment.id,
          orderId: order.id,
          amountUp: payment.order.rewardAmount,
          requestInfo: input.requestInfo
        });

        const metadata = this.safeMetadata(order, verified, {
          deliveryMode: "manual_precredited",
          manualCreditAuditId: audit.id,
          gameLogin: link.gameLogin
        });
        await tx.paymentAuditLog.createMany({
          data: [
            { actorType: "admin_future", actorId: input.actorId, eventType: "PAYMENT_APPROVED", entityType: "payment", entityId: payment.id, userId: payment.userId, orderId: order.id, paymentId: payment.id, requestId: input.requestInfo.requestId ?? null, success: true, metadata },
            { actorType: "system", eventType: "WALLET_CREDIT_POSTED", entityType: "wallet_transaction", entityId: walletTransaction.id, userId: payment.userId, orderId: order.id, paymentId: payment.id, walletTransactionId: walletTransaction.id, requestId: input.requestInfo.requestId ?? null, success: true, metadata: { amount: walletTransaction.amount, currencyType: walletTransaction.currencyType } },
            { actorType: "system", eventType: "REWARD_DELIVERY_DELIVERED_MANUAL", entityType: "reward_delivery", entityId: rewardDelivery.id, userId: payment.userId, orderId: order.id, paymentId: payment.id, rewardDeliveryId: rewardDelivery.id, walletTransactionId: walletTransaction.id, requestId: input.requestInfo.requestId ?? null, success: true, metadata: { deliveryMode: "manual_precredited", manualCreditAuditId: audit.id, rewardAmount: rewardDelivery.rewardAmount } },
            { actorType: "admin_future", actorId: input.actorId, eventType: ADMIN_RECONCILED_MANUAL_EVENT, entityType: "payment", entityId: payment.id, userId: payment.userId, orderId: order.id, paymentId: payment.id, rewardDeliveryId: rewardDelivery.id, walletTransactionId: walletTransaction.id, requestId: input.requestInfo.requestId ?? null, ipAddress: input.requestInfo.ip ?? null, userAgent: input.requestInfo.userAgent ?? null, success: true, metadata: { ...metadata, progressAdded: progress.created } }
          ]
        });

        return {
          alreadyApproved: false,
          orderNumber: order.orderNumber,
          paymentId: payment.id,
          walletTransactionId: walletTransaction.id,
          rewardDeliveryId: rewardDelivery.id,
          progressAdded: progress.created,
          gameDeliveryCreated: false
        };
      }, { timeout: 30_000 });
    } catch (error) {
      // Corrida perdida na claim (P2002) ou na chave de carteira: o outro request venceu.
      const normalized = isUniqueError(error) ? new AppError(409, "CONFLICT", "Reconciliacao concorrente ja em andamento ou concluida.") : error;
      await this.auditFailure(ADMIN_RECONCILED_MANUAL_EVENT, order, input, normalized);
      throw normalized;
    }
  }

  // Nunca inclui credenciais, headers, payload bruto ou segredos da Woovi.
  private safeMetadata(order: Order, verified: VerifiedWooviCharge, extra: Record<string, string | number | boolean | null>) {
    return {
      orderNumber: order.orderNumber,
      providerPaymentId: verified.charge.providerPaymentId,
      transactionID: verified.transactionId,
      amountCents: order.amountCents,
      rewardAmount: order.rewardAmount,
      wooviStatus: verified.charge.statusDetail,
      ...extra
    };
  }

  private async auditFailure(
    eventType: string,
    order: OrderWithPayment & { payment: Payment },
    input: ReconcileActor & { manualCreditAuditId?: string },
    error: unknown
  ) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId: input.actorId,
      eventType,
      entityType: "payment",
      entityId: order.payment.id,
      userId: order.userId,
      orderId: order.id,
      paymentId: order.payment.id,
      requestInfo: input.requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "unexpected_error",
      metadata: { orderNumber: order.orderNumber, manualCreditAuditId: input.manualCreditAuditId ?? null }
    }).catch(() => undefined);
  }
}

export const wooviReconciliationService = new WooviReconciliationService();
