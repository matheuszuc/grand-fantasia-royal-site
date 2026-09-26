import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { requireRewardOperator } from "../../middlewares/require-reward-operator.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import { manualRewardPurchaseService } from "./manual-reward-purchase.service.js";

export const manualPurchaseSearchSchema = z.object({
  search: z.string().trim().min(3).max(254)
}).strict();

export const manualPurchaseBodySchema = z.object({
  userId: z.uuid(),
  amount: z.number().int().min(1).max(1_000_000),
  externalReference: z.string().trim().min(3).max(100).regex(/^[A-Za-z0-9][A-Za-z0-9._:/-]*$/),
  confirmationText: z.string().min(1).max(100)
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
  const result = await manualRewardPurchaseService.create({
    ...body,
    actorId: request.adminUserId!,
    requestInfo: { requestId: request.id, ip: request.ip, userAgent: request.headers["user-agent"] }
  });
  reply.send(result);
}

export async function manualRewardPurchaseRoutes(app: FastifyInstance) {
  const read = [requireAllowedOrigin, requireRewardOperator, adminReadRateLimit];
  const write = [requireAllowedOrigin, requireRewardOperator, adminWriteRateLimit, requireJsonContentType, requireCsrf];
  app.get("/me", { preHandler: read }, getMe);
  app.get("/user", { preHandler: read }, getUser);
  app.post("/", { preHandler: write }, postPurchase);
}
