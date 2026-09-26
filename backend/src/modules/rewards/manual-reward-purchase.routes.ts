import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { requireAdmin } from "../../middlewares/require-admin.js";
import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import { recordPaymentAudit } from "../payments/audit.service.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import { prisma } from "../../database/prisma.js";
import { manualRewardPurchaseService } from "./manual-reward-purchase.service.js";

export const manualPurchaseSearchSchema = z.object({
  search: z.string().trim().min(3).max(254)
}).strict();

export const manualPurchaseBodySchema = z.object({
  userId: z.uuid(),
  amount: z.number().int().min(1).max(1_000_000),
  externalReference: z.string().trim().min(3).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/),
  confirmationText: z.string().min(1).max(100),
  confirmationCode: z.string().max(200)
}).strict();

const auditQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(100).default(20),
  search: z.string().trim().max(254).optional(),
  status: z.enum(["pending", "processing", "delivered", "failed", "unknown_external_outcome"]).optional()
}).strict();

async function getMe(request: FastifyRequest, reply: FastifyReply) {
  reply.send({ userId: request.adminUserId });
}

async function getUser(request: FastifyRequest, reply: FastifyReply) {
  const { search } = manualPurchaseSearchSchema.parse(request.query ?? {});
  reply.send(await manualRewardPurchaseService.findUser(search));
}

async function postPurchase(request: FastifyRequest, reply: FastifyReply) {
  const body = manualPurchaseBodySchema.parse(request.body ?? {});
  const requestInfo = { requestId: request.id, ip: request.ip, userAgent: request.headers["user-agent"] };
  try {
    assertResetConfirmationCode(body.confirmationCode);
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId: request.adminUserId!,
      eventType: "ADMIN_MANUAL_REWARD_PURCHASE",
      entityType: "wallet_transaction",
      userId: null,
      requestInfo,
      success: false,
      reason: "confirmation_code_rejected",
      metadata: { targetUserId: body.userId, amount: body.amount, externalReference: body.externalReference.trim().toUpperCase() }
    });
    throw error;
  }
  const result = await manualRewardPurchaseService.create({
    userId: body.userId,
    amount: body.amount,
    externalReference: body.externalReference,
    confirmationText: body.confirmationText,
    actorId: request.adminUserId!,
    requestInfo
  });
  reply.send(result);
}

async function getAudit(request: FastifyRequest, reply: FastifyReply) {
  const { page, limit, search, status } = auditQuerySchema.parse(request.query ?? {});
  const where = {
    ...(status ? { status } : {}),
    ...(search ? { OR: [
      { gameLogin: { contains: search, mode: "insensitive" as const } },
      { email: { contains: search, mode: "insensitive" as const } },
      { externalReference: { contains: search, mode: "insensitive" as const } }
    ] } : {})
  };
  const [total, audits] = await prisma.$transaction([
    prisma.manualRechargeAudit.count({ where }),
    prisma.manualRechargeAudit.findMany({
      where, orderBy: [{ createdAt: "desc" }, { id: "desc" }],
      skip: (page - 1) * limit, take: limit,
      select: { id: true, gameLogin: true, email: true, rcBefore: true, rcAdded: true,
        rcAfter: true, externalReference: true, status: true, performedBy: true,
        deliveredAt: true, createdAt: true, updatedAt: true }
    })
  ]);
  reply.send({ audits, pagination: { page, limit, total, totalPages: Math.ceil(total / limit) } });
}

export async function manualRewardPurchaseRoutes(app: FastifyInstance) {
  const read = [requireAllowedOrigin, requireAdmin, adminReadRateLimit];
  const write = [requireAllowedOrigin, requireAdmin, adminWriteRateLimit, requireJsonContentType, requireCsrf];
  app.get("/me", { preHandler: read }, getMe);
  app.get("/user", { preHandler: read }, getUser);
  app.get("/audit", { preHandler: read }, getAudit);
  app.post("/", { preHandler: write }, postPurchase);
}
