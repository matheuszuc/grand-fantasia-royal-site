import type { FastifyReply, FastifyRequest } from "fastify";
import { env } from "../config/env.js";
import { adminApiKeyService } from "../modules/admin/admin-api-key.service.js";
import { AppError } from "../utils/safe-error.js";

// Shared read-only catalog: any active administrative key may read item metadata.
// Keys never grant access to the public React pages or to additional write actions.
export async function requireWikiAccess(request: FastifyRequest, reply: FastifyReply) {
  reply.header("Cache-Control", "private, no-store");
  if (env.WIKI_PUBLIC_ENABLED) return;
  const secret = request.headers["x-admin-api-key"];
  const key = typeof secret === "string" ? await adminApiKeyService.findActiveBySecret(secret) : null;
  if (!key || key.user.role !== "ADMIN" || key.user.status !== "active") {
    throw new AppError(404, "NOT_FOUND", "Recurso nao encontrado.");
  }
  request.adminActor = { userId: key.userId, via: "api_key", apiKeyId: key.id, scope: key.scope };
  void adminApiKeyService.touchLastUsed(key.id).catch(() => {});
}
