import type { FastifyRequest } from "fastify";

import { sessionCookieName } from "../config/cookies.js";
import { env } from "../config/env.js";
import { authService } from "../modules/auth/auth.service.js";
import { AppError } from "../utils/safe-error.js";

// Guard das rotas de GESTAO de API keys (/admin/api-keys). Exige admin logado por cookie
// E que o userId esteja na allowlist ADMIN_API_KEY_ISSUER_USER_IDS. Emitir/revogar keys
// e mais sensivel que usa-las, por isso a restricao extra alem do role ADMIN.
export async function requireAdminApiKeyIssuer(request: FastifyRequest) {
  const user = await authService.getCurrentUser(request.cookies[sessionCookieName], {
    ip: request.ip,
    userAgent: request.headers["user-agent"]
  });

  if (user.role !== "ADMIN") {
    throw new AppError(403, "FORBIDDEN", "Acesso negado.");
  }

  if (!env.ADMIN_API_KEY_ISSUER_USER_IDS.includes(user.id)) {
    throw new AppError(403, "FORBIDDEN", "Emissao de API key nao autorizada.");
  }
}
