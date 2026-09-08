import type { FastifyReply, FastifyRequest } from "fastify";

import { isAllowedOrigin } from "../config/cors.js";
import { env } from "../config/env.js";
import { securityEventsService } from "../modules/security/security-events.service.js";
import { AppError } from "../utils/safe-error.js";

// O bypass e explicitamente restrito a DESENVOLVIMENTO. Antes a condicao era
// `!isProduction`, entao qualquer ambiente que nao fosse producao — staging
// incluido — rodava sem verificacao nenhuma de origem.
export function shouldBypassOriginCheck(nodeEnv: string) {
  return nodeEnv === "development";
}

// Decide a partir da MESMA allowlist do CORS (FRONTEND_URL + CORS_ORIGIN). Antes
// so FRONTEND_URL era considerada aqui, entao uma origem legitimamente liberada
// no CORS era recusada por este middleware.
export function isRequestOriginAllowed(headers: { origin?: string; referer?: string }) {
  const originAllowed = typeof headers.origin === "string" && isAllowedOrigin(headers.origin);
  const refererAllowed = typeof headers.referer === "string" && isAllowedOrigin(headers.referer);
  return originAllowed || refererAllowed;
}

export async function requireAllowedOrigin(request: FastifyRequest, _reply: FastifyReply) {
  if (shouldBypassOriginCheck(env.NODE_ENV)) {
    return;
  }

  const origin = request.headers.origin;
  const referer = request.headers.referer;

  if (isRequestOriginAllowed({ origin, referer })) {
    return;
  }

  await securityEventsService.record({
    eventType: "FORBIDDEN_ORIGIN",
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    metadata: {
      origin: typeof origin === "string" ? origin : null,
      referer: typeof referer === "string" ? referer : null
    }
  });

  throw new AppError(403, "FORBIDDEN_ORIGIN", "Origem não permitida.");
}
