import type { FastifyReply, FastifyRequest } from "fastify";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { assertHighValueConfirmationCode, assertResetConfirmationCode } from "../admin/admin.controller.js";
import {
  ADMIN_AP_HIGH_VALUE_THRESHOLD,
  reconcileManualDeliveryBodySchema,
  reconcileOrderBodySchema,
  reconcileOrderParamsSchema
} from "../admin/admin.schemas.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { getWebhookStats } from "../payments/woovi-webhook-telemetry.js";
import {
  ADMIN_RECONCILED_EVENT,
  ADMIN_RECONCILED_MANUAL_EVENT,
  wooviReconciliationService
} from "./woovi-reconciliation.service.js";

function getRequestInfo(request: FastifyRequest): AuditRequestInfo {
  return { ip: request.ip, userAgent: request.headers["user-agent"], requestId: request.id };
}

// Codigo invalido tambem gera auditoria success:false (mesmo padrao do credit-ap).
async function assertConfirmation(request: FastifyRequest, eventType: string, orderNumber: string, check: () => void) {
  try {
    check();
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId: request.adminActor?.userId ?? null,
      eventType,
      entityType: "order",
      requestInfo: getRequestInfo(request),
      success: false,
      reason: error instanceof AppError ? error.message : "invalid_confirmation",
      metadata: { orderNumber }
    });
    throw error;
  }
}

// GET /admin/orders/woovi-webhook-stats (somente leitura): contadores por resultado do
// webhook neste processo. received=0 por muito tempo => a Woovi nao esta chamando a URL.
export async function getWooviWebhookStatsController(_request: FastifyRequest, reply: FastifyReply) {
  reply.send(getWebhookStats());
}

// GET /admin/orders/:orderNumber/woovi-status (somente leitura, consulta ao vivo)
export async function getWooviStatusController(request: FastifyRequest, reply: FastifyReply) {
  const { orderNumber } = reconcileOrderParamsSchema.parse(request.params);
  reply.send(await wooviReconciliationService.inspect(orderNumber));
}

// GET /admin/orders/:orderNumber/manual-credit-candidates (somente leitura)
export async function getManualCreditCandidatesController(request: FastifyRequest, reply: FastifyReply) {
  const { orderNumber } = reconcileOrderParamsSchema.parse(request.params);
  reply.send(await wooviReconciliationService.listManualCreditCandidates(orderNumber));
}

// POST /admin/orders/:orderNumber/reconcile — fluxo NORMAL (entrega o AP via GameDelivery).
export async function postReconcileOrderController(request: FastifyRequest, reply: FastifyReply) {
  const { orderNumber } = reconcileOrderParamsSchema.parse(request.params);
  const body = reconcileOrderBodySchema.parse(request.body ?? {});
  const order = await wooviReconciliationService.findOrder(orderNumber);
  await assertConfirmation(request, ADMIN_RECONCILED_EVENT, orderNumber, () => {
    assertResetConfirmationCode(body.confirmationCode);
    if (order.rewardAmount > ADMIN_AP_HIGH_VALUE_THRESHOLD) assertHighValueConfirmationCode(body.highValueConfirmationCode);
  });

  reply.send(await wooviReconciliationService.reconcileNormal({
    orderNumber,
    expectedTransactionId: body.expectedTransactionId,
    acknowledgedManualCreditAuditIds: body.acknowledgedManualCreditAuditIds,
    actorId: request.adminActor?.userId ?? null,
    requestInfo: getRequestInfo(request)
  }));
}

// POST /admin/orders/:orderNumber/reconcile-manual-delivery — PERIGOSO: o AP ja foi
// creditado a mao. Registra pagamento/carteira/Escala e NAO cria GameDelivery.
export async function postReconcileManualDeliveryController(request: FastifyRequest, reply: FastifyReply) {
  const { orderNumber } = reconcileOrderParamsSchema.parse(request.params);
  const body = reconcileManualDeliveryBodySchema.parse(request.body ?? {});
  await assertConfirmation(request, ADMIN_RECONCILED_MANUAL_EVENT, orderNumber, () => {
    if (body.confirmOrderNumber !== orderNumber) {
      throw new AppError(400, "BAD_REQUEST", "confirmOrderNumber diverge do pedido.");
    }
    assertResetConfirmationCode(body.confirmationCode);
    assertHighValueConfirmationCode(body.highValueConfirmationCode);
  });

  reply.send(await wooviReconciliationService.reconcileManualDelivery({
    orderNumber,
    expectedTransactionId: body.expectedTransactionId,
    manualCreditAuditId: body.manualCreditAuditId,
    actorId: request.adminActor?.userId ?? null,
    requestInfo: getRequestInfo(request)
  }));
}
