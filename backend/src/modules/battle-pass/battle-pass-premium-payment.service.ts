import { prisma } from "../../database/prisma.js";
import { hashRequest } from "../idempotency/idempotency.utils.js";
import { ordersService } from "../orders/orders.service.js";
import { recordPaymentAudit } from "../payments/audit.service.js";
import { getPaymentProviderForStoredPayment } from "../payments/payment-provider.factory.js";
import type { PixCharge } from "../payments/payment-provider.types.js";

// Pedido Premium com a cobranca Pix que ja foi criada na Woovi.
export type PremiumOrderWithCharge = {
  id: string;
  userId: string;
  status: string;
  amountCents: number;
  currency: string;
  payment: {
    id: string;
    userId: string;
    status: string;
    provider: string;
    amountCents: number;
    currency: string;
    providerPaymentId: string | null;
    providerTxid: string | null;
  } | null;
};

export type PremiumChargeVerification =
  // Cobranca ainda pode ser paga: deve ser reaproveitada, nunca substituida.
  | { kind: "pending"; charge: PixCharge }
  // Woovi confirmou o pagamento; foi aprovado pelo servico central de pagamentos.
  | { kind: "approved"; held: boolean; duplicate: boolean }
  // Woovi confirmou que a cobranca nao pode mais ser paga (EXPIRED/CANCELLED).
  | { kind: "closed"; status: "expired" | "cancelled" }
  // Estado nao confiavel (falha de comunicacao, status desconhecido, divergencia):
  // nada e aprovado, nada e fechado e nenhuma cobranca nova pode ser criada.
  | { kind: "unresolved"; reason: string; providerFailure: boolean };

/**
 * Consulta o estado REAL da cobranca na Woovi e aplica somente transicoes seguras.
 * A aprovacao sempre passa por ordersService.approvePaymentFromVerifiedWebhook
 * (mesma logica do webhook: FOR UPDATE, idempotencia, retencao e duplicidade).
 */
export async function verifyPremiumChargeWithProvider(
  order: PremiumOrderWithCharge,
  source: string,
  requestId?: string
): Promise<PremiumChargeVerification> {
  const payment = order.payment;
  if (!payment || !(payment.providerPaymentId || payment.providerTxid)) {
    return { kind: "unresolved", reason: "charge_not_created", providerFailure: false };
  }

  const provider = getPaymentProviderForStoredPayment(payment.provider);
  if (!provider?.isEnabled()) {
    return { kind: "unresolved", reason: "provider_unavailable", providerFailure: true };
  }

  let charge: PixCharge;
  try {
    charge = await provider.getPixCharge({
      providerPaymentId: payment.providerPaymentId,
      txid: payment.providerTxid
    });
  } catch {
    // Timeout, 429, 5xx ou 404: nunca e prova de nao-pagamento.
    return { kind: "unresolved", reason: "provider_query_failed", providerFailure: true };
  }

  // Identidade da cobranca: correlationID e o ID do pedido; valor e conta conferidos.
  const identityMatches =
    charge.providerPaymentId === order.id &&
    payment.userId === order.userId &&
    payment.amountCents === order.amountCents &&
    payment.currency === order.currency;
  const amountMatches =
    charge.amountCents === null ||
    (charge.amountCents === order.amountCents && charge.currency === order.currency);

  if (!identityMatches || !amountMatches) {
    await recordPaymentAudit(prisma, {
      actorType: "system",
      eventType: "BATTLE_PASS_PREMIUM_CHARGE_MISMATCH",
      entityType: "payment",
      entityId: payment.id,
      userId: order.userId,
      orderId: order.id,
      paymentId: payment.id,
      requestInfo: { requestId },
      success: false,
      reason: identityMatches ? "amount_mismatch" : "identity_mismatch",
      metadata: { source, providerStatus: charge.statusDetail ?? charge.status }
    });
    return { kind: "unresolved", reason: "charge_mismatch", providerFailure: false };
  }

  if (charge.status === "pending") {
    return { kind: "pending", charge };
  }

  if (charge.status === "approved") {
    // O valor precisa estar presente para aprovar (mesma regra do status poll).
    if (charge.amountCents === null) {
      return { kind: "unresolved", reason: "approved_without_amount", providerFailure: false };
    }
    let result: Awaited<ReturnType<typeof ordersService.approvePaymentFromVerifiedWebhook>>;
    try {
      result = await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId: payment.id,
      providerPaymentId: charge.providerPaymentId,
      providerEventId: `status_poll:${charge.providerPaymentId}`,
      rawProviderStatus: charge.statusDetail ?? charge.status,
      providerPayloadHash: hashRequest(charge),
      requestId,
      metadata: {
        provider: charge.provider,
        source,
        providerPaymentId: charge.providerPaymentId,
        statusDetail: charge.statusDetail
      }
      });
    } catch {
      // Pedido/pagamento em estado nao aprovavel ou inconsistente: ja auditado pelo
      // servico central; permanece para analise, sem nova cobranca.
      return { kind: "unresolved", reason: "approval_rejected", providerFailure: false };
    }
    return {
      kind: "approved",
      held: "held" in result && result.held === true,
      duplicate: "duplicatePremiumPayment" in result && result.duplicatePremiumPayment === true
    };
  }

  if (charge.status === "expired" || charge.status === "cancelled") {
    const closedStatus = charge.status;
    const now = new Date();
    // Transicao condicional: se um webhook aprovou no meio tempo, nada muda aqui.
    await prisma.$transaction(async (tx) => {
      const closedPayment = await tx.payment.updateMany({
        where: { id: payment.id, status: { in: ["pending", "processing"] } },
        data: {
          status: closedStatus,
          rawProviderStatus: charge.statusDetail ?? charge.status,
          providerPayloadHash: hashRequest(charge)
        }
      });
      if (closedPayment.count === 0) return;
      await tx.order.updateMany({
        where: { id: order.id, status: "pending_payment" },
        data: { status: closedStatus, cancelledAt: now }
      });
      await recordPaymentAudit(tx, {
        actorType: "system",
        eventType: "BATTLE_PASS_PREMIUM_CHARGE_CLOSED_BY_PROVIDER",
        entityType: "payment",
        entityId: payment.id,
        userId: order.userId,
        orderId: order.id,
        paymentId: payment.id,
        requestInfo: { requestId },
        success: true,
        reason: closedStatus,
        metadata: { source, providerStatus: charge.statusDetail ?? charge.status }
      });
    });
    return { kind: "closed", status: closedStatus };
  }

  return { kind: "unresolved", reason: `provider_status_${charge.status}`, providerFailure: false };
}
