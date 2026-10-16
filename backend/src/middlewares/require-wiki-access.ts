import type { FastifyReply, FastifyRequest } from "fastify";
import { env } from "../config/env.js";
import { adminApiKeyService, keyAllowsScope } from "../modules/admin/admin-api-key.service.js";
import { AppError } from "../utils/safe-error.js";

// Escopo exigido para ler o catalogo com a Wiki publica desligada.
export const WIKI_READ_SCOPE = "wiki_read";

// Catalogo de leitura compartilhado. Enquanto WIKI_PUBLIC_ENABLED=false o acesso
// exige uma API key administrativa ATIVA E com escopo compativel — a mesma regra
// de require-admin-api-key.ts. Nao usamos requireAdminApiKey diretamente por duas
// propriedades especificas desta rota que precisam ser preservadas:
//   1. quando WIKI_PUBLIC_ENABLED=true a rota e publica e nao exige key nenhuma;
//   2. toda recusa responde 404 (nunca 401/403), para nao confirmar a existencia
//      do catalogo a quem nao deveria saber que ele esta ali.
export async function requireWikiAccess(request: FastifyRequest, reply: FastifyReply) {
  reply.header("Cache-Control", "private, no-store");
  if (env.WIKI_PUBLIC_ENABLED) return;
  const secret = request.headers["x-admin-api-key"];
  const provided = Array.isArray(secret) ? secret[0] : secret;
  const key = typeof provided === "string" ? await adminApiKeyService.findActiveBySecret(provided) : null;
  const scopeAllowed = key ? keyAllowsScope(key.scopes, WIKI_READ_SCOPE) : false;
  if (!key || !scopeAllowed || key.user.role !== "ADMIN" || key.user.status !== "active") {
    throw new AppError(404, "NOT_FOUND", "Recurso nao encontrado.");
  }
  request.adminActor = { userId: key.userId, via: "api_key", apiKeyId: key.id, scope: WIKI_READ_SCOPE, scopes: key.scopes };
  void adminApiKeyService.touchLastUsed(key.id).catch(() => {});
}
