import type { FastifyReply, FastifyRequest } from "fastify";

import { sessionCookieName } from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { normalizeEmail } from "../../utils/normalize-email.js";
import { AppError } from "../../utils/safe-error.js";
import { sessionsService } from "../sessions/sessions.service.js";
import { securityEventsService } from "./security-events.service.js";

type RateLimitBucket = {
  count: number;
  resetAt: number;
  lastSeenAt: number;
};

type ConsumeRateLimitInput = {
  key: string;
  max: number;
  window: string;
  now?: number;
};

// LIMITACAO CONHECIDA E ACEITA (premissa de instancia unica): os contadores vivem
// no heap do processo. Rodar N instancias do backend multiplica na pratica cada
// limite por N, e um restart zera todos os contadores. As defesas que NAO dependem
// disto e sobrevivem a ambos os casos sao o lock de conta em banco
// (LOGIN_ACCOUNT_LOCK_MAX_FAILURES) e os contadores de tentativa por desafio.
// Antes de escalar horizontalmente, migrar estes buckets para Redis/Postgres.
const buckets = new Map<string, RateLimitBucket>();
const MAX_BUCKETS = 10_000;
const BUCKET_TTL_MS = 60 * 60 * 1000;
const CLEANUP_INTERVAL_MS = 60 * 1000;
let lastCleanupAt = 0;

function cleanupBuckets(now: number) {
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS && buckets.size <= MAX_BUCKETS) return;
  lastCleanupAt = now;

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now || bucket.lastSeenAt + BUCKET_TTL_MS <= now) buckets.delete(key);
  }
  if (buckets.size < MAX_BUCKETS) return;

  // Sob pressao, descartamos primeiro os buckets que expiram mais cedo — nunca
  // por ordem de insercao. A ordem de insercao permitia que um flood de chaves
  // novas (login:email:<aleatorio>, register:ip:<aleatorio>) expulsasse
  // justamente o bucket ja bloqueado de um alvo real, zerando o contador dele.
  const byResetAt = [...buckets.entries()].sort((a, b) => a[1].resetAt - b[1].resetAt);
  for (const [key] of byResetAt) {
    if (buckets.size < MAX_BUCKETS) break;
    buckets.delete(key);
  }
}

function parseWindowToMs(window: string) {
  const normalizedWindow = window.trim().toLowerCase();
  const match = normalizedWindow.match(/^(\d+)\s*(ms|millisecond|milliseconds|s|sec|second|seconds|m|min|minute|minutes|h|hour|hours)$/);

  if (!match) {
    return 60 * 1000;
  }

  const value = Number(match[1]);
  const unit = match[2];

  if (unit === "ms" || unit === "millisecond" || unit === "milliseconds") {
    return value;
  }

  if (unit === "s" || unit === "sec" || unit === "second" || unit === "seconds") {
    return value * 1000;
  }

  if (unit === "m" || unit === "min" || unit === "minute" || unit === "minutes") {
    return value * 60 * 1000;
  }

  return value * 60 * 60 * 1000;
}

export function consumeRateLimit(input: ConsumeRateLimitInput) {
  const now = input.now ?? Date.now();
  const windowMs = parseWindowToMs(input.window);
  cleanupBuckets(now);
  const currentBucket = buckets.get(input.key);

  if (!currentBucket || currentBucket.resetAt <= now) {
    buckets.set(input.key, {
      count: 1,
      resetAt: now + windowMs,
      lastSeenAt: now
    });
    return true;
  }

  if (currentBucket.count >= input.max) {
    // O caminho bloqueado tambem "toca" a entrada. Sem isto o bucket de um alvo
    // que ja atingiu o limite ficava congelado na posicao mais antiga do Map e
    // era o primeiro candidato a eviccao — um atacante conseguia resetar o
    // proprio bloqueio inundando o Map com chaves unicas.
    currentBucket.lastSeenAt = now;
    buckets.delete(input.key);
    buckets.set(input.key, currentBucket);
    return false;
  }

  currentBucket.count += 1;
  currentBucket.lastSeenAt = now;
  buckets.delete(input.key);
  buckets.set(input.key, currentBucket);
  return true;
}

export function resetRateLimitsForTests() {
  buckets.clear();
  lastCleanupAt = 0;
}

export function getRateLimitBucketCountForTests() {
  return buckets.size;
}

function getEmailFromBody(body: unknown) {
  if (!body || typeof body !== "object" || !("email" in body)) {
    return null;
  }

  const email = (body as { email?: unknown }).email;

  if (typeof email !== "string") {
    return null;
  }

  return normalizeEmail(email);
}

function buildRateLimitError(message: string) {
  return new AppError(429, "RATE_LIMITED", message);
}

export async function loginRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const email = getEmailFromBody(request.body);
  const keys = [`login:ip:${request.ip}`];

  if (email) {
    keys.push(`login:email:${email}`);
  }

  const allowed = keys.every((key) =>
    consumeRateLimit({
      key,
      max: env.LOGIN_RATE_LIMIT_MAX,
      window: env.LOGIN_RATE_LIMIT_WINDOW
    })
  );

  if (!allowed) {
    await securityEventsService.record({
      eventType: "LOGIN_BLOCKED_RATE_LIMIT",
      ip: request.ip,
      userAgent: request.headers["user-agent"],
      metadata: { reasonCode: "RATE_LIMITED", ...(email ? { emailHmac: securityEventsService.hashSensitiveValue(email) } : {}) }
    });

    throw buildRateLimitError("Muitas requisições. Tente novamente em instantes.");
  }
}

export async function registerRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const allowed = consumeRateLimit({
    key: `register:ip:${request.ip}`,
    max: env.REGISTER_RATE_LIMIT_MAX,
    window: env.REGISTER_RATE_LIMIT_WINDOW
  });

  if (!allowed) {
    await securityEventsService.record({
      eventType: "REGISTER_BLOCKED_RATE_LIMIT",
      ip: request.ip,
      userAgent: request.headers["user-agent"],
      metadata: { reasonCode: "RATE_LIMITED" }
    });

    throw buildRateLimitError("Muitas tentativas. Tente novamente em instantes.");
  }
}

export async function emailVerificationRateLimit(
  request: FastifyRequest,
  _reply: FastifyReply
) {
  const email = getEmailFromBody(request.body);
  const keys = [`email-verification:ip:${request.ip}`];

  if (email) {
    keys.push(`email-verification:email:${email}`);
  }

  const allowed = keys.every((key) =>
    consumeRateLimit({
      key,
      max: env.EMAIL_VERIFICATION_RATE_LIMIT_MAX,
      window: env.EMAIL_VERIFICATION_RATE_LIMIT_WINDOW
    })
  );

  if (!allowed) {
    throw buildRateLimitError("Muitas tentativas. Tente novamente em instantes.");
  }
}

// Rate limit for the reCAPTCHA fallback endpoint (code submission). Per-IP guard
// against brute-forcing 6-digit codes at the HTTP layer; the per-challenge attempt
// cap (RECAPTCHA_FALLBACK_MAX_ATTEMPTS) is the second line of defence. Reuses the
// e-mail-verification limits, which have the same shape.
export async function recaptchaFallbackRateLimit(
  request: FastifyRequest,
  _reply: FastifyReply
) {
  const allowed = consumeRateLimit({
    key: `recaptcha-fallback:ip:${request.ip}`,
    max: env.EMAIL_VERIFICATION_RATE_LIMIT_MAX,
    window: env.EMAIL_VERIFICATION_RATE_LIMIT_WINDOW
  });

  if (!allowed) {
    throw buildRateLimitError("Muitas tentativas. Tente novamente em instantes.");
  }
}

export async function passwordResetRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const email = getEmailFromBody(request.body);
  const keys = [`password-reset:ip:${request.ip}`];

  if (email) {
    keys.push(`password-reset:email:${email}`);
  }

  const allowed = keys.every((key) =>
    consumeRateLimit({
      key,
      max: env.PASSWORD_RESET_RATE_LIMIT_MAX,
      window: env.PASSWORD_RESET_RATE_LIMIT_WINDOW
    })
  );

  if (!allowed) {
    throw buildRateLimitError("Muitas tentativas. Tente novamente em instantes.");
  }
}

export function consumePaymentCreationRateLimit(input: {
  userId: string;
  ip: string;
  now?: number;
}) {
  return [`payment-create:user:${input.userId}`, `payment-create:ip:${input.ip}`].every((key) =>
    consumeRateLimit({
      key,
      max: env.PAYMENT_CREATION_RATE_LIMIT_MAX,
      window: env.PAYMENT_CREATION_RATE_LIMIT_WINDOW,
      now: input.now
    })
  );
}

export async function paymentCreationRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const sessionToken = request.cookies[sessionCookieName];
  const session = sessionToken ? await sessionsService.findValidSession(sessionToken) : null;

  if (!session) {
    throw new AppError(401, "UNAUTHORIZED", "Nao autorizado.");
  }

  if (!consumePaymentCreationRateLimit({ userId: session.userId, ip: request.ip })) {
    throw buildRateLimitError("Muitas tentativas de criar pagamento. Tente novamente em instantes.");
  }
}

// Rate limit das rotas admin de escrita (reset/tiers-box/tiers-items). Chave por IP
// combinada com apiKeyId quando a requisicao vem via API key (request.adminActor); via
// cookie/sessao (sem key) cai no fallback "cookie", limitando so por IP. Espelha o
// padrao de registerRateLimit (429 + evento de seguranca).
export async function adminWriteRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const apiKeyId = request.adminActor?.apiKeyId;
  const allowed = consumeRateLimit({
    key: `admin-write:${request.ip}:${apiKeyId ?? "cookie"}`,
    max: env.ADMIN_WRITE_RATE_LIMIT_MAX,
    window: env.ADMIN_WRITE_RATE_LIMIT_WINDOW
  });

  if (!allowed) {
    await securityEventsService.record({
      eventType: "ADMIN_WRITE_BLOCKED_RATE_LIMIT",
      ip: request.ip,
      userAgent: request.headers["user-agent"],
      metadata: { reasonCode: "RATE_LIMITED", ...(apiKeyId ? { apiKeyId } : {}) }
    });

    throw buildRateLimitError("Muitas requisições. Tente novamente em instantes.");
  }
}

// Rate limit das rotas admin de LEITURA (consulta ao inventario do jogo). Mais
// permissivo que o de escrita e com evento de seguranca proprio
// (ADMIN_READ_BLOCKED_RATE_LIMIT), para nao poluir a telemetria de escrita. Mesma
// chave por IP + apiKeyId (fallback "cookie" quando via sessao).
export async function adminReadRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const apiKeyId = request.adminActor?.apiKeyId;
  const allowed = consumeRateLimit({
    key: `admin-read:${request.ip}:${apiKeyId ?? "cookie"}`,
    max: env.ADMIN_READ_RATE_LIMIT_MAX,
    window: env.ADMIN_READ_RATE_LIMIT_WINDOW
  });

  if (!allowed) {
    await securityEventsService.record({
      eventType: "ADMIN_READ_BLOCKED_RATE_LIMIT",
      ip: request.ip,
      userAgent: request.headers["user-agent"],
      metadata: { reasonCode: "RATE_LIMITED", ...(apiKeyId ? { apiKeyId } : {}) }
    });

    throw buildRateLimitError("Muitas requisições. Tente novamente em instantes.");
  }
}

export async function rankingRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const allowed = consumeRateLimit({
    key: `ranking:ip:${request.ip}`,
    max: env.RANKING_RATE_LIMIT_MAX,
    window: env.RANKING_RATE_LIMIT_WINDOW
  });

  if (!allowed) {
    throw buildRateLimitError("Muitas requisições. Tente novamente em instantes.");
  }
}

export async function codexRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const allowed = consumeRateLimit({
    key: `codex:ip:${request.ip}`,
    max: env.CODEX_RATE_LIMIT_MAX,
    window: env.CODEX_RATE_LIMIT_WINDOW
  });

  if (!allowed) {
    throw buildRateLimitError("Muitas requisições. Tente novamente em instantes.");
  }
}
