import assert from "node:assert/strict";
import test from "node:test";

import type { FastifyReply, FastifyRequest } from "fastify";

import { env } from "../../config/env.js";
import {
  consumePaymentCreationRateLimit,
  consumeRateLimit,
  loginRateLimit,
  getRateLimitBucketCountForTests,
  resetRateLimitsForTests
} from "./rate-limit.js";
import { securityEventsService } from "./security-events.service.js";

test("login bloqueia depois do limite sem revelar se a conta existe", async () => {
  resetRateLimitsForTests();
  const previousMax = env.LOGIN_RATE_LIMIT_MAX;
  const previousWindow = env.LOGIN_RATE_LIMIT_WINDOW;
  const previousRecord = securityEventsService.record;
  env.LOGIN_RATE_LIMIT_MAX = 2;
  env.LOGIN_RATE_LIMIT_WINDOW = "15 minutes";
  securityEventsService.record = async () => undefined as never;

  const request = {
    ip: "203.0.113.10",
    body: { email: "player@example.com" },
    headers: {}
  } as FastifyRequest;

  try {
    await loginRateLimit(request, {} as FastifyReply);
    await loginRateLimit(request, {} as FastifyReply);
    await assert.rejects(
      () => loginRateLimit(request, {} as FastifyReply),
      (error: unknown) => {
        const rateLimitError = error as { statusCode?: number; code?: string; message?: string };
        assert.equal(rateLimitError.statusCode, 429);
        assert.equal(rateLimitError.code, "RATE_LIMITED");
        assert.equal(rateLimitError.message?.includes("player@example.com"), false);
        return true;
      }
    );
  } finally {
    env.LOGIN_RATE_LIMIT_MAX = previousMax;
    env.LOGIN_RATE_LIMIT_WINDOW = previousWindow;
    securityEventsService.record = previousRecord;
    resetRateLimitsForTests();
  }
});

test("evento de rate limit armazena HMAC do email, nunca o email em claro", async () => {
  resetRateLimitsForTests();
  const previousMax = env.LOGIN_RATE_LIMIT_MAX;
  const previousRecord = securityEventsService.record;
  env.LOGIN_RATE_LIMIT_MAX = 1;
  let metadata: unknown;
  securityEventsService.record = (async (input) => { metadata = input.metadata; }) as typeof securityEventsService.record;
  const request = { ip: "203.0.113.11", body: { email: "Player@Example.com" }, headers: {} } as FastifyRequest;
  try {
    await loginRateLimit(request, {} as FastifyReply);
    await assert.rejects(() => loginRateLimit(request, {} as FastifyReply));
    assert.deepEqual(metadata, { reasonCode: "RATE_LIMITED", emailHmac: securityEventsService.hashSensitiveValue("player@example.com") });
    assert.equal(JSON.stringify(metadata).includes("player@example.com"), false);
  } finally {
    env.LOGIN_RATE_LIMIT_MAX = previousMax;
    securityEventsService.record = previousRecord;
    resetRateLimitsForTests();
  }
});

test("mapa de rate limit permanece limitado sob chaves hostis", () => {
  resetRateLimitsForTests();
  for (let index = 0; index < 12_000; index += 1) {
    consumeRateLimit({ key: `hostile:${index}`, max: 1, window: "1 hour", now: 1_000 + index });
  }
  assert.equal(getRateLimitBucketCountForTests(), 10_000);
  resetRateLimitsForTests();
});

test("bucket volta a aceitar requisicoes depois da janela", () => {
  resetRateLimitsForTests();
  const input = { key: "test:window", max: 1, window: "1 minute" };

  assert.equal(consumeRateLimit({ ...input, now: 1_000 }), true);
  assert.equal(consumeRateLimit({ ...input, now: 60_999 }), false);
  assert.equal(consumeRateLimit({ ...input, now: 61_000 }), true);
});

test("criacao de pagamento limita por usuario e IP e reinicia depois da janela", () => {
  resetRateLimitsForTests();
  const previousMax = env.PAYMENT_CREATION_RATE_LIMIT_MAX;
  const previousWindow = env.PAYMENT_CREATION_RATE_LIMIT_WINDOW;
  env.PAYMENT_CREATION_RATE_LIMIT_MAX = 2;
  env.PAYMENT_CREATION_RATE_LIMIT_WINDOW = "1 minute";

  try {
    const input = { userId: "user-1", ip: "203.0.113.20" };
    assert.equal(consumePaymentCreationRateLimit({ ...input, now: 1_000 }), true);
    assert.equal(consumePaymentCreationRateLimit({ ...input, now: 2_000 }), true);
    assert.equal(consumePaymentCreationRateLimit({ ...input, now: 3_000 }), false);
    assert.equal(consumePaymentCreationRateLimit({ ...input, now: 61_000 }), true);
  } finally {
    env.PAYMENT_CREATION_RATE_LIMIT_MAX = previousMax;
    env.PAYMENT_CREATION_RATE_LIMIT_WINDOW = previousWindow;
    resetRateLimitsForTests();
  }
});
