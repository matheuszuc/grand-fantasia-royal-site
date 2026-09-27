import type { Order, Payment } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { hashRequest } from "../idempotency/idempotency.utils.js";
import { recordPaymentAudit } from "../payments/audit.service.js";
import { getPaymentProviderForStoredPayment } from "../payments/payment-provider.factory.js";
import type { PixCharge } from "../payments/payment-provider.types.js";
import { findBlockingManualCredits, MANUAL_CREDIT_BLOCK_REASON } from "./manual-credit-guard.js";

// Reconciliacao AUTOMATICA de um pedido Woovi pendente (polling do usuario e cron).
// Consulta a Woovi ao vivo e so aprova com COMPLETED + correlationID ecoado pela
// Woovi = Order.id + transactionID presente (e igual ao salvo, se houver) + valor +
// BRL, e sem credito manual de AP compativel. A aprovacao passa sempre pelo fluxo
// oficial (FOR UPDATE + idempotencia), recebido por injecao para evitar ciclo de import.

export type ApproveFn = (input: {
  paymentId: string;
  providerPaymentId?: string | null;
  providerEventId?: string | null;
  rawProviderStatus?: string | null;
  providerPayloadHash?: string | null;
  requestId?: string | null;
  metadata?: Record<string, string | number | boolean | null>;
}) => Promise<{ alreadyApproved: boolean } & Record<string, unknown>>;

export type AutoReconcileOutcome =
  | { kind: "approved"; alreadyApproved: boolean; held: boolean }
  | { kind: "pending" }
  | { kind: "not_paid"; status: string }
  | { kind: "blocked_manual_credit"; auditIds: string[] }
  | { kind: "mismatch"; reason: string }
  | { kind: "rejected"; reason: string }
  | { kind: "provider_failure" }
  | { kind: "skipped"; reason: string };

export const AUTO_APPROVE_BLOCKED_EVENT = "PAYMENT_AUTO_APPROVE_BLOCKED_MANUAL_CREDIT";

function completedChargeMismatch(order: Order, payment: Payment, charge: PixCharge) {
  if (charge.metadata?.correlationIDFromProvider !== true || charge.providerPaymentId !== order.id) return "correlation_mismatch";
  if (!charge.txid) return "transaction_missing";
  if (payment.providerTxid && payment.providerTxid !== charge.txid) return "transaction_mismatch";
  if (charge.amountCents !== order.amountCents || payment.amountCents !== order.amountCents) return "amount_mismatch";
  if (charge.currency !== "BRL" || order.currency !== "BRL" || payment.currency !== "BRL") return "currency_mismatch";
  return null;
}

export async function autoReconcileWooviOrder(
  order: Order & { payment: Payment | null },
  source: "user_status_poll" | "woovi_reconciliation_cron",
  approve: ApproveFn,
  requestId?: string,
  timeoutMs?: number
): Promise<AutoReconcileOutcome> {
  const payment = order.payment;
  if (!payment || payment.orderId !== order.id) return { kind: "skipped", reason: "no_payment" };
  if (payment.provider !== "woovi") return { kind: "skipped", reason: "not_woovi" };
  if (!payment.providerPaymentId && !payment.providerTxid) return { kind: "skipped", reason: "charge_not_created" };

  const provider = getPaymentProviderForStoredPayment(payment.provider);
  if (!provider?.isEnabled()) return { kind: "provider_failure" };

  let charge: PixCharge;
  try {
    charge = await provider.getPixCharge({ providerPaymentId: payment.providerPaymentId, txid: payment.providerTxid, timeoutMs });
  } catch {
    // Timeout, 429, 5xx, 404: nunca e prova de pagamento nem de nao-pagamento.
    return { kind: "provider_failure" };
  }

  const completed = charge.status === "approved" && (charge.statusDetail ?? "").toUpperCase() === "COMPLETED";
  if (!completed) {
    await prisma.payment.update({
      where: { id: payment.id },
      data: { rawProviderStatus: charge.statusDetail ?? charge.status, providerPayloadHash: hashRequest(charge) }
    });
    if (charge.status === "pending") return { kind: "pending" };
    if (charge.status === "expired" || charge.status === "cancelled" || charge.status === "failed") {
      return { kind: "not_paid", status: charge.statusDetail ?? charge.status };
    }
    return { kind: "mismatch", reason: `unexpected_status_${(charge.statusDetail ?? charge.status).toString().toLowerCase()}` };
  }

  const mismatch = completedChargeMismatch(order, payment, charge);
  if (mismatch) {
    console.warn("[woovi-reconcile] COMPLETED charge rejected", { orderNumber: order.orderNumber, source, reason: mismatch });
    return { kind: "mismatch", reason: mismatch };
  }

  const blocking = await findBlockingManualCredits(order);
  if (blocking.length > 0) {
    const already = await prisma.paymentAuditLog.findFirst({
      where: { paymentId: payment.id, eventType: AUTO_APPROVE_BLOCKED_EVENT },
      select: { id: true }
    });
    if (!already) {
      await recordPaymentAudit(prisma, {
        actorType: "system",
        eventType: AUTO_APPROVE_BLOCKED_EVENT,
        entityType: "payment",
        entityId: payment.id,
        userId: order.userId,
        orderId: order.id,
        paymentId: payment.id,
        requestInfo: { requestId },
        success: false,
        reason: MANUAL_CREDIT_BLOCK_REASON,
        metadata: { orderNumber: order.orderNumber, source, candidateAuditIds: blocking, transactionID: charge.txid }
      });
    }
    console.warn("[woovi-reconcile] auto approval blocked by manual AP credit", { orderNumber: order.orderNumber, source });
    return { kind: "blocked_manual_credit", auditIds: blocking };
  }

  try {
    const result = await approve({
      paymentId: payment.id,
      providerPaymentId: charge.providerPaymentId,
      providerEventId: `${source}:${charge.txid}`,
      rawProviderStatus: charge.statusDetail ?? charge.status,
      providerPayloadHash: hashRequest({ correlationID: charge.providerPaymentId, transactionID: charge.txid, value: charge.amountCents }),
      requestId,
      metadata: {
        provider: "woovi",
        source,
        correlationID: charge.providerPaymentId,
        transactionID: charge.txid,
        statusDetail: charge.statusDetail
      }
    });
    return { kind: "approved", alreadyApproved: result.alreadyApproved, held: result.held === true };
  } catch (error) {
    // Estado nao aprovavel/inconsistente: ja auditado pelo fluxo central.
    if (error instanceof AppError) return { kind: "rejected", reason: error.message };
    throw error;
  }
}
