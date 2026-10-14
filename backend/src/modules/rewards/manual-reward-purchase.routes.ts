import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { AppError } from "../../utils/safe-error.js";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { requireAdmin } from "../../middlewares/require-admin.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import { recordPaymentAudit } from "../payments/audit.service.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import { prisma } from "../../database/prisma.js";
import { manualRewardPurchaseService } from "./manual-reward-purchase.service.js";

export const manualPurchaseSearchSchema = z.object({
  search: z.string().trim().min(3).max(254)
}).strict();

// Referencia humana: uma linha, sem caracteres de controle/bidi invisiveis.
const UNSAFE_REFERENCE_CHARS = /[\p{Cc}\p{Cs}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
// Frontend antigo (sem operationId) ainda usa a referencia como chave de
// idempotencia; mantem o formato restrito original para esse caminho.
const LEGACY_REFERENCE_FORMAT = /^[A-Za-z0-9][A-Za-z0-9._:/-]*$/;

export const manualPurchaseBodySchema = z.object({
  userId: z.uuid(),
  amount: z.number().int().min(1).max(1_000_000),
  externalReference: z.string().trim().min(1).max(200).refine((value) => !UNSAFE_REFERENCE_CHARS.test(value)),
  confirmationText: z.string().min(1).max(100),
  confirmationCode: z.string().max(200),
  operationId: z.uuid().transform((value) => value.toLowerCase()).optional()
}).strict().superRefine((body, ctx) => {
  if (!body.operationId && (body.externalReference.length < 3 || body.externalReference.length > 100
    || !LEGACY_REFERENCE_FORMAT.test(body.externalReference))) {
    ctx.addIssue({ code: "custom", path: ["externalReference"], message: "legacy reference format" });
  }
});

function parsePurchaseBody(raw: unknown) {
  const parsed = manualPurchaseBodySchema.safeParse(raw ?? {});
  if (parsed.success) return parsed.data;
  const fields = new Set(parsed.error.issues.map((issue) => issue.path[0]));
  if (fields.has("externalReference")) {
    throw new AppError(400, "MANUAL_PURCHASE_INVALID_REFERENCE",
      "Referencia externa invalida: use de 1 a 200 caracteres em uma unica linha.");
  }
  if (fields.has("operationId")) {
    throw new AppError(400, "MANUAL_PURCHASE_INVALID_OPERATION", "Identificador da operacao invalido. Recarregue a pagina.");
  }
  throw parsed.error;
}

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
  const body = parsePurchaseBody(request.body);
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
      metadata: {
        targetUserId: body.userId, amount: body.amount, operationId: body.operationId ?? null,
        externalReference: body.operationId ? body.externalReference : body.externalReference.toUpperCase()
      }
    });
    throw error;
  }
  const result = await manualRewardPurchaseService.create({
    userId: body.userId,
    amount: body.amount,
    externalReference: body.externalReference,
    operationId: body.operationId,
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

// GET /audit e o UNICO endpoint desta rota acessivel tambem pela ferramenta externa
// (Royal Team) via X-Admin-Api-Key, com o mesmo scope de leitura de pedidos usado em
// GET /admin/orders/purchase-totals ("orders_read"). Com o header presente, vale SO a
// key (sem fallback para cookie e sem checagem de Origin); sem o header, segue o
// fluxo do painel web: origem permitida + sessao de ADMIN. Escritas nao mudam.
const requireAuditApiKey = requireAdminToolAuth("orders_read");
async function requireAuditReadAuth(request: FastifyRequest, reply: FastifyReply) {
  if (request.headers["x-admin-api-key"] !== undefined) {
    await requireAuditApiKey(request);
    return;
  }
  await requireAllowedOrigin(request, reply);
  await requireAdmin(request);
}

export async function manualRewardPurchaseRoutes(app: FastifyInstance) {
  const read = [requireAllowedOrigin, requireAdmin, adminReadRateLimit];
  const write = [requireAllowedOrigin, requireAdmin, adminWriteRateLimit, requireJsonContentType, requireCsrf];
  app.get("/me", { preHandler: read }, getMe);
  app.get("/user", { preHandler: read }, getUser);
  app.get("/audit", { preHandler: [requireAuditReadAuth, adminReadRateLimit] }, getAudit);
  app.post("/", { preHandler: write }, postPurchase);
}
