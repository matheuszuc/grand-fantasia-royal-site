import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireAdmin } from "../../middlewares/require-admin.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { manualPurchaseSearchSchema } from "../rewards/manual-reward-purchase.routes.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import { adminAccountTransferService } from "./admin-account-transfer.service.js";

async function getAccount(request: FastifyRequest, reply: FastifyReply) {
  const { search } = manualPurchaseSearchSchema.parse(request.query ?? {});
  reply.send(await adminAccountTransferService.findAccount(search));
}

async function postTransfer(request: FastifyRequest, reply: FastifyReply) {
  const requestInfo = { requestId: request.id, ip: request.ip, userAgent: request.headers["user-agent"] };
  reply.send(await adminAccountTransferService.transfer(request.body, request.adminUserId!, requestInfo));
}

async function postResendResetLink(request: FastifyRequest, reply: FastifyReply) {
  const requestInfo = { requestId: request.id, ip: request.ip, userAgent: request.headers["user-agent"] };
  reply.send(await adminAccountTransferService.resendPasswordResetLink(request.body, request.adminUserId!, requestInfo));
}

// Troca de e-mail da conta (transferencia de titularidade) pelo painel admin do site.
// Mesmo controle das demais telas admin do site: sessao ADMIN + origem + CSRF na escrita.
export async function adminAccountTransferRoutes(app: FastifyInstance) {
  const read = [requireAllowedOrigin, requireAdmin, adminReadRateLimit];
  const write = [requireAllowedOrigin, requireAdmin, adminWriteRateLimit, requireJsonContentType, requireCsrf];
  app.get("/account", { preHandler: read }, getAccount);
  app.post("/", { preHandler: write }, postTransfer);
  app.post("/resend-reset-link", { preHandler: write }, postResendResetLink);
}
