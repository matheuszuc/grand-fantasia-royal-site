import { timingSafeEqual } from "node:crypto";

import type { FastifyReply, FastifyRequest } from "fastify";

import { sessionCookieName } from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { recordPaymentAudit } from "../payments/audit.service.js";
import { userRewardCycleService } from "../rewards/reward-cycle.service.js";
import { adminApiKeyService } from "./admin-api-key.service.js";
import {
  apiKeyIdParamsSchema,
  createApiKeyBodySchema,
  replaceTierItemsBodySchema,
  resetRewardScaleBodySchema,
  updateTierBoxBodySchema
} from "./admin.schemas.js";

function getRequestInfo(request: FastifyRequest) {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    requestId: request.id
  };
}

// Validacao do codigo de confirmacao do reset em massa. Falha fechada: sem a env
// configurada ou com codigo divergente, rejeita com 403 antes de tocar o banco.
// Comparacao em tempo constante para nao vazar o codigo por timing. Exportado para
// reuso por outras acoes administrativas sensiveis (ex.: snapshot manual do ranking).
export function assertResetConfirmationCode(provided: string) {
  const expected = env.ADMIN_RESET_CONFIRMATION_CODE;

  if (!expected) {
    throw new AppError(403, "FORBIDDEN", "Reset indisponivel.");
  }

  const providedBuffer = Buffer.from(provided, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");

  if (
    providedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    throw new AppError(403, "FORBIDDEN", "Codigo de confirmacao invalido.");
  }
}

export async function getAdminMeController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send({
    ok: true,
    role: "ADMIN"
  });
}

export async function getAdminUsersController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const users = await prisma.user.findMany({
    take: 100,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      name: true,
      email: true,
      role: true,
      status: true,
      emailVerifiedAt: true,
      createdAt: true,
      lastLoginAt: true
    }
  });

  reply.send({
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      status: u.status,
      emailVerified: Boolean(u.emailVerifiedAt),
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null
    }))
  });
}

export async function getAdminOrdersController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const orders = await prisma.order.findMany({
    take: 100,
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { email: true, name: true } }
    }
  });

  reply.send({
    orders: orders.map((o) => ({
      id: o.id,
      orderNumber: o.orderNumber,
      userName: o.user.name,
      userEmail: o.user.email,
      packageName: o.packageName,
      packageCode: o.packageCode,
      amountCents: o.amountCents,
      currency: o.currency,
      rewardAmount: o.rewardAmount,
      status: o.status,
      createdAt: o.createdAt.toISOString(),
      paidAt: o.paidAt?.toISOString() ?? null
    }))
  });
}

export async function getAdminGameDeliveriesController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const deliveries = await prisma.gameDelivery.findMany({
    take: 100,
    orderBy: { createdAt: "desc" },
    include: {
      user: { select: { email: true, name: true } }
    }
  });

  reply.send({
    deliveries: deliveries.map((d) => ({
      id: d.id,
      userName: d.user.name,
      userEmail: d.user.email,
      type: d.type,
      status: d.status,
      rewardTierCode: d.rewardTierCode ?? null,
      attempts: d.attempts,
      lastError: d.lastError ?? null,
      createdAt: d.createdAt.toISOString(),
      deliveredAt: d.deliveredAt?.toISOString() ?? null
    }))
  });
}

export async function getAdminAuditLogsController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const logs = await prisma.paymentAuditLog.findMany({
    take: 100,
    orderBy: { createdAt: "desc" },
    select: {
      id: true,
      actorType: true,
      actorId: true,
      eventType: true,
      entityType: true,
      userId: true,
      orderId: true,
      success: true,
      reason: true,
      createdAt: true,
      user: { select: { name: true, email: true } }
    }
  });

  reply.send({
    logs: logs.map((l) => ({
      id: l.id,
      eventType: l.eventType,
      entityType: l.entityType,
      actorType: l.actorType,
      actorId: l.actorId ?? null,
      userId: l.userId ?? null,
      userName: l.user?.name ?? null,
      userEmail: l.user?.email ?? null,
      orderId: l.orderId ?? null,
      success: l.success,
      reason: l.reason ?? null,
      createdAt: l.createdAt.toISOString()
    }))
  });
}

// [2] Reset em massa da Escala de Recompensas. Encerra todos os ciclos ativos e abre
// um novo ciclo zerado por usuario (sem carry-over). Exige confirmationCode valido.
export async function postAdminResetRewardScaleController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const admin = await authService.getCurrentUser(
    request.cookies[sessionCookieName],
    getRequestInfo(request)
  );
  const body = resetRewardScaleBodySchema.parse(request.body ?? {});
  assertResetConfirmationCode(body.confirmationCode);

  const result = await userRewardCycleService.resetAllActiveCycles({
    adminUserId: admin.id,
    requestInfo: getRequestInfo(request)
  });

  reply.send({
    ok: true,
    affectedUsers: result.affectedUsers
  });
}

// [3] Atualiza o box_game_item_id de um rank. Rejeita (409) se outro rank ATIVO ja
// usa esse id; 404 se o tierCode nao existe. Reflete imediatamente na allowlist
// dinamica de entrega de caixas (sem deploy).
export async function postAdminUpdateTierBoxController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = updateTierBoxBodySchema.parse(request.body ?? {});
  assertResetConfirmationCode(body.confirmationCode);

  const tier = await prisma.rewardTier.findUnique({
    where: {
      code: body.tierCode
    }
  });

  if (!tier) {
    throw new AppError(404, "NOT_FOUND", "Rank nao encontrado.");
  }

  const conflict = await prisma.rewardTier.findFirst({
    where: {
      isActive: true,
      boxGameItemId: body.boxGameItemId,
      NOT: {
        id: tier.id
      }
    },
    select: {
      code: true
    }
  });

  if (conflict) {
    throw new AppError(409, "CONFLICT", "boxGameItemId ja utilizado por outro rank ativo.");
  }

  const updated = await prisma.rewardTier.update({
    where: {
      id: tier.id
    },
    data: {
      boxGameItemId: body.boxGameItemId
    }
  });

  reply.send({
    ok: true,
    tier: {
      code: updated.code,
      boxGameItemId: updated.boxGameItemId
    }
  });
}

// [4] Substitui integralmente os itens da caixa de um rank (DELETE dos antigos +
// INSERT dos novos, em transacao). 404 se o tierCode nao existe.
export async function postAdminReplaceTierItemsController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = replaceTierItemsBodySchema.parse(request.body ?? {});
  assertResetConfirmationCode(body.confirmationCode);

  const tier = await prisma.rewardTier.findUnique({
    where: {
      code: body.tierCode
    }
  });

  if (!tier) {
    throw new AppError(404, "NOT_FOUND", "Rank nao encontrado.");
  }

  await prisma.$transaction(async (tx) => {
    await tx.rewardTierItem.deleteMany({
      where: {
        rewardTierId: tier.id
      }
    });

    await tx.rewardTierItem.createMany({
      data: body.items.map((item) => ({
        rewardTierId: tier.id,
        itemName: item.itemName,
        itemDescription: item.itemDescription ?? null,
        gameItemId: item.gameItemId,
        quantity: item.quantity,
        displayOrder: item.displayOrder
      }))
    });
  });

  reply.send({
    ok: true,
    tierCode: tier.code,
    itemsCount: body.items.length
  });
}

// --- Gestao de API keys admin (protegida por requireAdminApiKeyIssuer) ---

// Cria uma API key para um userId ADMIN. Retorna o segredo em texto puro UMA UNICA VEZ.
export async function postAdminCreateApiKeyController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const issuer = await authService.getCurrentUser(
    request.cookies[sessionCookieName],
    getRequestInfo(request)
  );
  const body = createApiKeyBodySchema.parse(request.body ?? {});

  const targetUser = await prisma.user.findUnique({
    where: { id: body.userId },
    select: { id: true, role: true }
  });

  if (!targetUser) {
    throw new AppError(404, "NOT_FOUND", "Usuario alvo nao encontrado.");
  }

  if (targetUser.role !== "ADMIN") {
    throw new AppError(409, "CONFLICT", "API key so pode ser emitida para um usuario ADMIN.");
  }

  const { record, secret } = await adminApiKeyService.createKey({
    userId: body.userId,
    label: body.label,
    scope: body.scope,
    createdByUserId: issuer.id
  });

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId: issuer.id,
    eventType: "ADMIN_API_KEY_CREATED",
    entityType: "admin_api_key",
    entityId: record.id,
    userId: body.userId,
    requestInfo: getRequestInfo(request),
    success: true,
    metadata: {
      label: record.label,
      scope: record.scope,
      keyPrefix: record.keyPrefix
    }
  });

  reply.status(201).send({
    ok: true,
    // Segredo exibido UMA vez — nao e recuperavel depois.
    secret,
    apiKey: {
      id: record.id,
      userId: record.userId,
      label: record.label,
      scope: record.scope,
      keyPrefix: record.keyPrefix,
      createdAt: record.createdAt.toISOString()
    }
  });
}

export async function getAdminApiKeysController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const keys = await adminApiKeyService.list();

  reply.send({
    apiKeys: keys.map((key) => ({
      id: key.id,
      userId: key.userId,
      label: key.label,
      scope: key.scope,
      keyPrefix: key.keyPrefix,
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
      createdAt: key.createdAt.toISOString(),
      revokedAt: key.revokedAt?.toISOString() ?? null,
      revokedReason: key.revokedReason ?? null
    }))
  });
}

export async function postAdminRevokeApiKeyController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const issuer = await authService.getCurrentUser(
    request.cookies[sessionCookieName],
    getRequestInfo(request)
  );
  const params = apiKeyIdParamsSchema.parse(request.params);
  const revoked = await adminApiKeyService.revoke(params.id, "admin_revoked");

  if (!revoked) {
    throw new AppError(404, "NOT_FOUND", "API key nao encontrada.");
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId: issuer.id,
    eventType: "ADMIN_API_KEY_REVOKED",
    entityType: "admin_api_key",
    entityId: revoked.id,
    userId: revoked.userId,
    requestInfo: getRequestInfo(request),
    success: true,
    metadata: {
      label: revoked.label,
      scope: revoked.scope
    }
  });

  reply.send({
    ok: true,
    apiKey: {
      id: revoked.id,
      revokedAt: revoked.revokedAt?.toISOString() ?? null
    }
  });
}
