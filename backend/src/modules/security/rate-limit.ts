import type { FastifyReply, FastifyRequest } from "fastify";

import { sessionCookieName } from "../../config/cookies.js";
import { env, isProduction } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { normalizeEmail } from "../../utils/normalize-email.js";
import { AppError } from "../../utils/safe-error.js";
import { sessionsService } from "../sessions/sessions.service.js";
import { usersRepository } from "../users/users.repository.js";
import { securityEventsService } from "./security-events.service.js";
import { tokenService } from "./token.service.js";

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

// Buckets em memoria: usados pelos limites de alto volume (ranking, codex, leitura
// admin) e, fora de producao, por todos. Em producao os limites sensiveis usam
// consumePersistentRateLimit (Postgres), que sobrevive a restart e vale entre instancias.
const buckets = new Map<string, RateLimitBucket>();
const MAX_BUCKETS = 10_000;
const CLEANUP_INTERVAL_MS = 60 * 1000;
let lastCleanupAt = 0;

function cleanupBuckets(now: number) {
  if (now - lastCleanupAt < CLEANUP_INTERVAL_MS && buckets.size < MAX_BUCKETS) return;
  lastCleanupAt = now;

  for (const [key, bucket] of buckets) {
    if (bucket.resetAt <= now) buckets.delete(key);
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
    // Never evict an active restriction: refuse new identities at capacity.
    if (!currentBucket && buckets.size >= MAX_BUCKETS) return false;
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

// Contador atomico em Postgres: uma unica instrucao abre a janela, incrementa ou
// reinicia a janela vencida. A chave e armazenada como HMAC (pode conter e-mail/IP).
export async function consumePersistentRateLimit(input: ConsumeRateLimitInput) {
  const now = new Date(input.now ?? Date.now());
  const resetAt = new Date(now.getTime() + parseWindowToMs(input.window));
  const keyHash = tokenService.hashOptionalValue(`rate-limit:${input.key}`)!;
  const rows = await prisma.$queryRaw<Array<{ count: number }>>`
    INSERT INTO "rate_limit_counters" ("key_hash", "count", "reset_at")
    VALUES (${keyHash}, 1, ${resetAt})
    ON CONFLICT ("key_hash") DO UPDATE SET
      "count" = CASE WHEN "rate_limit_counters"."reset_at" <= ${now} THEN 1
                     ELSE "rate_limit_counters"."count" + 1 END,
      "reset_at" = CASE WHEN "rate_limit_counters"."reset_at" <= ${now} THEN ${resetAt}
                        ELSE "rate_limit_counters"."reset_at" END
    RETURNING "count"`;
  return (rows[0]?.count ?? Number.POSITIVE_INFINITY) <= input.max;
}

// Limites sensiveis: persistentes em producao; em desenvolvimento/testes, memoria.
async function consumeSensitiveRateLimit(input: ConsumeRateLimitInput) {
  return isProduction ? consumePersistentRateLimit(input) : consumeRateLimit(input);
}

async function consumeAllSensitive(keys: string[], max: number, window: string) {
  // Consome todas as chaves (sem curto-circuito), como o comportamento anterior.
  const results = [];
  for (const key of keys) results.push(await consumeSensitiveRateLimit({ key, max, window }));
  return results.every(Boolean);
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

async function isKnownLoginIpForEmail(email: string, ip: string) {
  const user = await usersRepository.findByNormalizedEmail(email);
  return user ? sessionsService.isKnownLoginIp(user.id, ip) : false;
}

export async function loginRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const email = getEmailFromBody(request.body);
  const keys = [`login:ip:${request.ip}`];

  // O bucket por e-mail protege contra forca bruta distribuida, mas tambem permite que
  // terceiros esgotem o limite da vitima. Um IP de onde o dono ja entrou fica isento
  // dele (continua sujeito ao bucket por IP).
  if (email && !(await isKnownLoginIpForEmail(email, request.ip))) {
    keys.push(`login:email:${email}`);
  }

  const allowed = await consumeAllSensitive(keys, env.LOGIN_RATE_LIMIT_MAX, env.LOGIN_RATE_LIMIT_WINDOW);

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
  const allowed = await consumeSensitiveRateLimit({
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

  const allowed = await consumeAllSensitive(
    keys,
    env.EMAIL_VERIFICATION_RATE_LIMIT_MAX,
    env.EMAIL_VERIFICATION_RATE_LIMIT_WINDOW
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
  const allowed = await consumeSensitiveRateLimit({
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

  const allowed = await consumeAllSensitive(
    keys,
    env.PASSWORD_RESET_RATE_LIMIT_MAX,
    env.PASSWORD_RESET_RATE_LIMIT_WINDOW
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

  const allowed = isProduction
    ? await consumeAllSensitive(
      [`payment-create:user:${session.userId}`, `payment-create:ip:${request.ip}`],
      env.PAYMENT_CREATION_RATE_LIMIT_MAX,
      env.PAYMENT_CREATION_RATE_LIMIT_WINDOW
    )
    : consumePaymentCreationRateLimit({ userId: session.userId, ip: request.ip });

  if (!allowed) {
    throw buildRateLimitError("Muitas tentativas de criar pagamento. Tente novamente em instantes.");
  }
}

// Tentativas de cupom (previa e criacao de pedido com couponCode), por conta e por IP:
// impede descobrir codigos por forca bruta. Pedido sem cupom nao consome este limite.
export async function couponValidationRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const body = request.body;
  if (!body || typeof body !== "object" || !("couponCode" in body) || (body as { couponCode?: unknown }).couponCode === undefined) return;
  const sessionToken = request.cookies[sessionCookieName];
  const session = sessionToken ? await sessionsService.findValidSession(sessionToken) : null;
  if (!session) throw new AppError(401, "UNAUTHORIZED", "Nao autorizado.");
  const keys = [`coupon-validate:user:${session.userId}`, `coupon-validate:ip:${request.ip}`];
  const allowed = isProduction
    ? await consumeAllSensitive(keys, env.COUPON_VALIDATION_RATE_LIMIT_MAX, env.COUPON_VALIDATION_RATE_LIMIT_WINDOW)
    : keys.map((key) => consumeRateLimit({ key, max: env.COUPON_VALIDATION_RATE_LIMIT_MAX, window: env.COUPON_VALIDATION_RATE_LIMIT_WINDOW }))
      .every(Boolean);
  if (!allowed) throw buildRateLimitError("Muitas tentativas de cupom. Tente novamente mais tarde.");
}

// Rate limit das rotas admin de escrita (reset/tiers-box/tiers-items). Chave por IP
// combinada com apiKeyId quando a requisicao vem via API key (request.adminActor); via
// cookie/sessao (sem key) cai no fallback "cookie", limitando so por IP. Espelha o
// padrao de registerRateLimit (429 + evento de seguranca).
export async function adminWriteRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const apiKeyId = request.adminActor?.apiKeyId;
  const allowed = await consumeSensitiveRateLimit({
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

// Perfil do jogador (avatar e personagens). A listagem de personagens consulta o banco
// do jogo, entao o limite protege o gf_gs de chamadas em loop.
export async function profileRateLimit(request: FastifyRequest, _reply: FastifyReply) {
  const allowed = consumeRateLimit({
    key: `profile:ip:${request.ip}`,
    max: 30,
    window: "1 minute"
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
