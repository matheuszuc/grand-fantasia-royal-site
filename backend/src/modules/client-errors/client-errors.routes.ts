import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";

import { env } from "../../config/env.js";
import { requireJsonContentType } from "../../middlewares/content-type.js";
import { isRequestOriginAllowed, shouldBypassOriginCheck } from "../../middlewares/origin-check.js";
import { consumeRateLimit } from "../security/rate-limit.js";

// Recebe erros de JavaScript do navegador (tela branca, falha de reCAPTCHA etc.)
// e apenas os registra no logger com a tag "client-error". Sem banco, sem
// autenticacao (o erro pode ocorrer antes do login) e sem CSRF: a rota nao le
// cookie de sessao nem altera estado, entao nao ha acao a forjar. Como defesa
// contra abuso: JSON obrigatorio (forca preflight CORS cross-origin), Origin/
// Referer da allowlist, corpo pequeno e rate limit por IP em memoria.

export const CLIENT_ERROR_RATE_LIMIT_MAX = 10;
export const CLIENT_ERROR_RATE_LIMIT_WINDOW = "1 minute";
const BODY_LIMIT_BYTES = 32 * 1024;

const LIMITS = {
  message: 500,
  stack: 4000,
  source: 40,
  route: 200,
  userAgent: 300,
  language: 20,
  hostname: 100,
  timestamp: 40,
  buildVersion: 40
} as const;

type ClientErrorField = keyof typeof LIMITS;

// Remove query strings/fragmentos, e-mails e qualquer coisa com cara de segredo.
export function scrubClientText(value: string, maxLength: number) {
  return value
    .slice(0, maxLength * 2)
    .replace(/[\u0000-\u0008\u000b\u000c\u000e-\u001f\u007f]/g, "")
    .replace(/(https?:\/\/[^\s?#)'"]*)[?#][^\s)'"]*/gi, "$1")
    .replace(/[^\s@'"<>()]+@[^\s@'"<>()]+\.[^\s@'"<>()]+/g, "[email]")
    .replace(/\b(bearer|token|password|senha|secret|cookie|authorization)(["']?\s*[:=]\s*)\S+/gi, "$1$2[redacted]")
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, "[token]")
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, "[token]")
    .slice(0, maxLength);
}

function sanitizeRoute(value: string) {
  const path = value.split(/[?#]/)[0] ?? "";
  return scrubClientText(path, LIMITS.route);
}

// Whitelist estrita: campos desconhecidos (email, senha, formulario...) sao descartados.
export function sanitizeClientErrorPayload(body: unknown) {
  const input = body && typeof body === "object" && !Array.isArray(body) ? (body as Record<string, unknown>) : {};
  const output: Partial<Record<ClientErrorField, string>> = {};

  for (const field of Object.keys(LIMITS) as ClientErrorField[]) {
    const value = input[field];
    if (typeof value !== "string" || value.length === 0) continue;
    output[field] = field === "route" ? sanitizeRoute(value) : scrubClientText(value, LIMITS[field]);
  }

  return output;
}

async function clientErrorGuard(request: FastifyRequest, reply: FastifyReply) {
  if (!consumeRateLimit({ key: `client-errors:${request.ip}`, max: CLIENT_ERROR_RATE_LIMIT_MAX, window: CLIENT_ERROR_RATE_LIMIT_WINDOW })) {
    return reply.status(429).send({ error: { code: "RATE_LIMITED", message: "Muitas requisicoes." } });
  }

  if (!shouldBypassOriginCheck(env.NODE_ENV) && !isRequestOriginAllowed(request.headers)) {
    // Descarta em silencio: nao grava evento de seguranca (evita amplificar spam no banco).
    return reply.status(204).send();
  }
}

export async function clientErrorsRoutes(app: FastifyInstance) {
  app.post(
    "/",
    {
      bodyLimit: BODY_LIMIT_BYTES,
      preHandler: [requireJsonContentType, clientErrorGuard]
    },
    async (request, reply) => {
      const clientError = sanitizeClientErrorPayload(request.body);

      if (clientError.message) {
        request.log.warn({ tag: "client-error", clientError }, "client-error");
      }

      return reply.status(204).send();
    }
  );
}
