import { timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";
import type { FastifyReply, FastifyRequest } from "fastify";

import { sessionCookieName } from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { recordPaymentAudit } from "../payments/audit.service.js";
import { ordersService } from "../orders/orders.service.js";
import { adminApiKeyService } from "./admin-api-key.service.js";
import {
  adminAuditLogsQuerySchema,
  adminGameDeliveriesQuerySchema,
  adminOrdersQuerySchema,
  adminUsersQuerySchema,
  apiKeyIdParamsSchema,
  createApiKeyBodySchema,
  heldPaymentParamsSchema,
  renewApiKeyBodySchema,
  releaseHeldPaymentBodySchema,
  replaceTierItemsBodySchema,
  updateTierBoxBodySchema
} from "./admin.schemas.js";
import {
  endOfUtcDay,
  getGameDeliverySource,
  getGameDeliverySourceFilter,
  getPagination,
  getSaoPauloMonthRange,
  maskIpAddress,
  sanitizeAuditMetadata,
  toPagination
} from "./admin-read.utils.js";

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

export async function getAdminSummaryController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const period = getSaoPauloMonthRange();
  const paidStatuses = ["paid", "fulfilled"];
  const monthlyPaidWhere: Prisma.OrderWhereInput = {
    status: { in: paidStatuses },
    paidAt: { gte: period.start, lt: period.end }
  };

  const [
    totalUsers,
    activeUsers,
    verifiedUsers,
    discordUsers,
    pendingOrders,
    monthlyPaidOrders,
    monthlyRevenue,
    pendingDeliveries,
    failedDeliveries,
    monthlyDailyClaims,
    recentOrders,
    recentDeliveries,
    recentAuditLogs,
    latestSnapshot
  ] = await Promise.all([
    prisma.user.count(),
    prisma.user.count({ where: { status: "active" } }),
    prisma.user.count({ where: { emailVerifiedAt: { not: null } } }),
    prisma.user.count({ where: { discordUserId: { not: null } } }),
    prisma.order.count({ where: { status: "pending_payment" } }),
    prisma.order.count({ where: monthlyPaidWhere }),
    prisma.order.aggregate({
      where: monthlyPaidWhere,
      _sum: { amountCents: true, rewardAmount: true }
    }),
    prisma.gameDelivery.count({ where: { status: { in: ["pending", "processing"] } } }),
    prisma.gameDelivery.count({ where: { status: "failed" } }),
    prisma.dailyLoginClaim.count({
      where: { claimedAt: { gte: period.start, lt: period.end } }
    }),
    prisma.order.findMany({
      take: 5,
      orderBy: { createdAt: "desc" },
      include: { user: { select: { name: true, email: true } } }
    }),
    prisma.gameDelivery.findMany({
      take: 5,
      orderBy: { createdAt: "desc" },
      include: { user: { select: { name: true, email: true } } }
    }),
    prisma.paymentAuditLog.findMany({
      take: 5,
      orderBy: { createdAt: "desc" },
      select: { id: true, eventType: true, success: true, createdAt: true }
    }),
    prisma.rankingMonthlySnapshot.findFirst({
      orderBy: [{ snapshotYear: "desc" }, { snapshotMonth: "desc" }, { createdAt: "desc" }],
      select: { snapshotMonth: true, snapshotYear: true, createdAt: true }
    })
  ]);

  reply.send({
    period: { month: period.month, year: period.year },
    metrics: {
      totalUsers,
      activeUsers,
      verifiedUsers,
      discordUsers,
      pendingOrders,
      monthlyPaidOrders,
      monthlyRevenueCents: monthlyRevenue._sum.amountCents ?? 0,
      monthlyRoyalCoin: monthlyRevenue._sum.rewardAmount ?? 0,
      pendingDeliveries,
      failedDeliveries,
      monthlyDailyClaims
    },
    recentOrders: recentOrders.map((order) => ({
      id: order.id,
      orderNumber: order.orderNumber,
      userName: order.user.name,
      userEmail: order.user.email,
      amountCents: order.amountCents,
      currency: order.currency,
      status: order.status,
      createdAt: order.createdAt.toISOString()
    })),
    recentDeliveries: recentDeliveries.map((delivery) => ({
      id: delivery.id,
      userName: delivery.user.name,
      userEmail: delivery.user.email,
      type: delivery.type,
      status: delivery.status,
      gfAccountName: delivery.gfAccountName,
      itemId: delivery.itemId,
      itemQuantity: delivery.itemQuantity,
      createdAt: delivery.createdAt.toISOString()
    })),
    recentAuditLogs: recentAuditLogs.map((log) => ({
      ...log,
      createdAt: log.createdAt.toISOString()
    })),
    latestSnapshot: latestSnapshot ? {
      month: latestSnapshot.snapshotMonth,
      year: latestSnapshot.snapshotYear,
      createdAt: latestSnapshot.createdAt.toISOString()
    } : null
  });
}

export async function getAdminUsersController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const query = adminUsersQuerySchema.parse(request.query);
  const where: Prisma.UserWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.role ? { role: query.role } : {}),
    ...(query.emailVerified === undefined ? {} : {
      emailVerifiedAt: query.emailVerified ? { not: null } : null
    }),
    ...(query.discordLinked === undefined ? {} : {
      discordUserId: query.discordLinked ? { not: null } : null
    }),
    ...(query.gameLinked === undefined ? {} : {
      gameAccounts: query.gameLinked ? { some: {} } : { none: {} }
    }),
    ...(query.search ? {
      OR: [
        { name: { contains: query.search, mode: "insensitive" } },
        { email: { contains: query.search, mode: "insensitive" } },
        { gameAccounts: { some: { gameLogin: { contains: query.search, mode: "insensitive" } } } }
      ]
    } : {})
  };
  const [total, users] = await Promise.all([
    prisma.user.count({ where }),
    prisma.user.findMany({
      ...getPagination(query.page, query.pageSize),
      where,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        name: true,
        email: true,
        role: true,
        status: true,
        emailVerifiedAt: true,
        discordUserId: true,
        discordUsername: true,
        discordGlobalName: true,
        createdAt: true,
        lastLoginAt: true,
        gameAccounts: {
          take: 1,
          orderBy: { createdAt: "asc" },
          select: { gameLogin: true, status: true, linkedAt: true }
        }
      }
    })
  ]);

  reply.send({
    users: users.map((u) => ({
      id: u.id,
      name: u.name,
      email: u.email,
      role: u.role,
      status: u.status,
      emailVerified: Boolean(u.emailVerifiedAt),
      discordLinked: Boolean(u.discordUserId),
      discordUsername: u.discordGlobalName ?? u.discordUsername ?? null,
      gameAccount: u.gameAccounts[0] ? {
        gameLogin: u.gameAccounts[0].gameLogin,
        status: u.gameAccounts[0].status,
        linkedAt: u.gameAccounts[0].linkedAt?.toISOString() ?? null
      } : null,
      createdAt: u.createdAt.toISOString(),
      lastLoginAt: u.lastLoginAt?.toISOString() ?? null
    })),
    pagination: toPagination(query.page, query.pageSize, total)
  });
}

export function buildAdminOrdersWhere(query: ReturnType<typeof adminOrdersQuerySchema.parse>): Prisma.OrderWhereInput {
  return {
    ...(query.status ? { status: query.status } : {}),
    ...(query.provider ? { payment: { is: { provider: query.provider } } } : {}),
    ...(query.dateFrom || query.dateTo || query.dateToExclusive ? {
      createdAt: {
        ...(query.dateFrom ? { gte: query.dateFrom } : {}),
        ...(query.dateToExclusive ? { lt: query.dateToExclusive } : {}),
        ...(query.dateTo && !query.dateToExclusive ? { lte: endOfUtcDay(query.dateTo) } : {})
      }
    } : {}),
    ...(query.search ? {
      OR: [
        { orderNumber: { contains: query.search, mode: "insensitive" } },
        { user: { name: { contains: query.search, mode: "insensitive" } } },
        { user: { email: { contains: query.search, mode: "insensitive" } } },
        { payment: { is: { providerTxid: { equals: query.search } } } },
        { payment: { is: { providerTxid: { startsWith: query.search } } } },
        { payment: { is: { providerPaymentId: { equals: query.search } } } },
        { payment: { is: { providerPaymentId: { startsWith: query.search } } } }
      ]
    } : {})
  };
}

export async function getAdminOrdersController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const query = adminOrdersQuerySchema.parse(request.query);
  const where = buildAdminOrdersWhere(query);
  const [total, orders] = await Promise.all([
    prisma.order.count({ where }),
    prisma.order.findMany({
      ...getPagination(query.page, query.pageSize),
      where,
      orderBy: { createdAt: "desc" },
      include: {
        user: { select: { email: true, name: true } },
        payment: { select: { provider: true, providerPaymentId: true, providerTxid: true, status: true, expiresAt: true } }
      }
    })
  ]);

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
      provider: o.payment?.provider ?? null,
      paymentStatus: o.payment?.status ?? null,
      externalPaymentId: o.payment?.providerPaymentId ?? null,
      txid: o.payment?.providerTxid ?? null,
      expiresAt: o.payment?.expiresAt?.toISOString() ?? o.expiresAt?.toISOString() ?? null,
      createdAt: o.createdAt.toISOString(),
      paidAt: o.paidAt?.toISOString() ?? null
    })),
    pagination: toPagination(query.page, query.pageSize, total)
  });
}

export function assertHighValueConfirmationCode(provided: string | undefined) {
  const expected = env.ADMIN_HIGH_VALUE_CONFIRMATION_CODE;
  if (!expected || !provided) {
    throw new AppError(403, "FORBIDDEN", "Confirmacao adicional de alto valor invalida.");
  }
  const providedBuffer = Buffer.from(provided, "utf8");
  const expectedBuffer = Buffer.from(expected, "utf8");
  if (
    providedBuffer.length !== expectedBuffer.length ||
    !timingSafeEqual(providedBuffer, expectedBuffer)
  ) {
    throw new AppError(403, "FORBIDDEN", "Confirmacao adicional de alto valor invalida.");
  }
}

export async function postAdminReleaseHeldPaymentController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const params = heldPaymentParamsSchema.parse(request.params ?? {});
  const body = releaseHeldPaymentBodySchema.parse(request.body ?? {});
  const requestInfo = getRequestInfo(request);
  try {
    assertResetConfirmationCode(body.confirmationCode);
    const result = await ordersService.releaseHeldPayment(params.paymentId, requestInfo);
    await recordPaymentAudit(prisma, {
      actorType: "admin",
      actorId: request.adminActor?.userId ?? request.adminUserId ?? null,
      eventType: "PAYMENT_HELD_RELEASED_MANUALLY",
      entityType: "payment",
      entityId: params.paymentId,
      paymentId: params.paymentId,
      requestInfo,
      success: true
    });
    reply.send({ ok: true, result });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin",
      actorId: request.adminActor?.userId ?? request.adminUserId ?? null,
      eventType: "PAYMENT_HELD_RELEASE_FAILED",
      entityType: "payment",
      entityId: params.paymentId,
      paymentId: params.paymentId,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Falha na liberacao manual."
    });
    throw error;
  }
}

export async function getAdminGameDeliveriesController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const query = adminGameDeliveriesQuerySchema.parse(request.query);
  const where: Prisma.GameDeliveryWhereInput = {
    ...(query.status ? { status: query.status } : {}),
    ...(query.type ? { type: query.type } : {}),
    ...getGameDeliverySourceFilter(query.source),
    ...(query.itemId ? { itemId: query.itemId } : {}),
    ...(query.gameLogin ? {
      gfAccountName: { contains: query.gameLogin, mode: "insensitive" }
    } : {}),
    ...(query.dateFrom || query.dateTo ? {
      createdAt: {
        ...(query.dateFrom ? { gte: query.dateFrom } : {}),
        ...(query.dateTo ? { lte: endOfUtcDay(query.dateTo) } : {})
      }
    } : {})
  };
  const [total, deliveries] = await Promise.all([
    prisma.gameDelivery.count({ where }),
    prisma.gameDelivery.findMany({
      ...getPagination(query.page, query.pageSize),
      where,
      orderBy: { createdAt: "desc" },
      include: {
        battlePassClaims: {
          select: { level: true, track: true },
          take: 1
        },
        user: { select: { email: true, name: true } }
      }
    })
  ]);

  reply.send({
    deliveries: deliveries.map((d) => ({
      id: d.id,
      userName: d.user.name,
      userEmail: d.user.email,
      type: d.type,
      source: getGameDeliverySource(d),
      status: d.status,
      rewardTierCode: d.rewardTierCode ?? null,
      battlePassLevel: d.battlePassClaims[0]?.level ?? null,
      battlePassTrack: d.battlePassClaims[0]?.track ?? null,
      gameLogin: d.gfAccountName ?? null,
      itemId: d.itemId ?? null,
      quantity: d.itemQuantity ?? d.apAmount ?? null,
      domainReference: d.rewardTierClaimId ?? d.rewardDeliveryId ?? d.orderId ?? null,
      attempts: d.attempts,
      lastError: d.lastError ?? null,
      createdAt: d.createdAt.toISOString(),
      deliveredAt: d.deliveredAt?.toISOString() ?? null
    })),
    pagination: toPagination(query.page, query.pageSize, total)
  });
}

export async function getAdminAuditLogsController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const query = adminAuditLogsQuerySchema.parse(request.query);
  const where: Prisma.PaymentAuditLogWhereInput = {
    ...(query.action ? { eventType: { contains: query.action, mode: "insensitive" } } : {}),
    ...(query.actor ? {
      OR: [
        { actorType: { contains: query.actor, mode: "insensitive" } },
        { actorId: { contains: query.actor, mode: "insensitive" } }
      ]
    } : {}),
    ...(query.success === undefined ? {} : { success: query.success }),
    ...(query.targetType ? { entityType: { contains: query.targetType, mode: "insensitive" } } : {}),
    ...(query.dateFrom || query.dateTo ? {
      createdAt: {
        ...(query.dateFrom ? { gte: query.dateFrom } : {}),
        ...(query.dateTo ? { lte: endOfUtcDay(query.dateTo) } : {})
      }
    } : {})
  };
  const [total, logs] = await Promise.all([
    prisma.paymentAuditLog.count({ where }),
    prisma.paymentAuditLog.findMany({
      ...getPagination(query.page, query.pageSize),
      where,
      orderBy: { createdAt: "desc" },
      select: {
        id: true,
        actorType: true,
        actorId: true,
        eventType: true,
        entityType: true,
        entityId: true,
        userId: true,
        orderId: true,
        success: true,
        reason: true,
        ipAddress: true,
        metadata: true,
        createdAt: true,
        user: { select: { name: true, email: true } }
      }
    })
  ]);

  reply.send({
    logs: logs.map((l) => ({
      id: l.id,
      eventType: l.eventType,
      entityType: l.entityType,
      entityId: l.entityId ?? null,
      actorType: l.actorType,
      actorId: l.actorId ?? null,
      userId: l.userId ?? null,
      userName: l.user?.name ?? null,
      userEmail: l.user?.email ?? null,
      orderId: l.orderId ?? null,
      success: l.success,
      reason: l.reason ?? null,
      ipAddress: maskIpAddress(l.ipAddress),
      metadata: sanitizeAuditMetadata(l.metadata),
      createdAt: l.createdAt.toISOString()
    })),
    pagination: toPagination(query.page, query.pageSize, total)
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
    select: { id: true, role: true, status: true }
  });

  if (!targetUser) {
    throw new AppError(404, "NOT_FOUND", "Usuario alvo nao encontrado.");
  }

  if (targetUser.role !== "ADMIN" || targetUser.status !== "active") {
    throw new AppError(409, "CONFLICT", "API key so pode ser emitida para um usuario ADMIN ativo.");
  }

  const { record, secret } = await adminApiKeyService.createKey({
    userId: body.userId,
    label: body.label,
    scopes: body.scopes,
    createdByUserId: issuer.id,
    expiresInDays: body.expiresInDays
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
      scopes: record.scopes,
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
      scopes: record.scopes,
      // Compatibilidade com clientes que ainda leem um campo unico.
      scope: record.scopes.join(","),
      keyPrefix: record.keyPrefix,
      createdAt: record.createdAt.toISOString(),
      expiresAt: record.expiresAt?.toISOString() ?? null
    }
  });
}

export async function getAdminApiKeysController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const keys = await adminApiKeyService.list();
  const now = Date.now();

  reply.send({
    apiKeys: keys.map((key) => ({
      id: key.id,
      userId: key.userId,
      label: key.label,
      scopes: key.scopes,
      scope: key.scopes.join(","),
      keyPrefix: key.keyPrefix,
      lastUsedAt: key.lastUsedAt?.toISOString() ?? null,
      createdAt: key.createdAt.toISOString(),
      revokedAt: key.revokedAt?.toISOString() ?? null,
      revokedReason: key.revokedReason ?? null,
      expiresAt: key.expiresAt?.toISOString() ?? null,
      // Keys antigas sem validade continuam valendo; o painel as destaca para renovar.
      neverExpires: key.expiresAt === null,
      expirationStatus: key.expiresAt === null
        ? "never"
        : key.expiresAt.getTime() <= now ? "expired" : "valid"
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
      scopes: revoked.scopes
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

export async function postAdminRenewApiKeyController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const issuer = await authService.getCurrentUser(
    request.cookies[sessionCookieName],
    getRequestInfo(request)
  );
  const params = apiKeyIdParamsSchema.parse(request.params);
  const body = renewApiKeyBodySchema.parse(request.body ?? {});
  const renewed = await adminApiKeyService.renew(params.id, body.expiresInDays);
  if (!renewed) {
    throw new AppError(
      409,
      "CONFLICT",
      "API key revogada, expirada ou inexistente; emita uma nova chave."
    );
  }
  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId: issuer.id,
    eventType: "ADMIN_API_KEY_RENEWED",
    entityType: "admin_api_key",
    entityId: renewed.id,
    userId: renewed.userId,
    requestInfo: getRequestInfo(request),
    success: true,
    metadata: { expiresAt: renewed.expiresAt?.toISOString() ?? null }
  });
  reply.send({
    ok: true,
    apiKey: { id: renewed.id, expiresAt: renewed.expiresAt?.toISOString() ?? null }
  });
}
