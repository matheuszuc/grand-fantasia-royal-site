import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gameAccountService } from "../game-account/game-account.service.js";
import { passwordService } from "./password.service.js";
import { passwordSynchronizationService } from "./password-synchronization.service.js";
import { csrfService } from "./csrf.service.js";
import {
  consumeRateLimit,
  getRateLimitBucketCountForTests,
  resetRateLimitsForTests
} from "./rate-limit.js";
import { securityEventsService } from "./security-events.service.js";
import { isReceivedAtWithinWindow } from "../battle-pass/mission-webhook.service.js";
import { readChallengePayload } from "./recaptcha-fallback.service.js";
import { encryptSensitiveJson } from "./pending-game-account-crypto.js";
import { getIdleCutoff } from "../sessions/sessions.repository.js";

// Item 4 — o bucket bloqueado precisa sobreviver a um flood de chaves novas.
// Antes, o caminho `count >= max` retornava cedo sem reinserir a entrada no Map,
// entao ela ficava congelada como a mais antiga e era a primeira evictada; um
// atacante zerava o proprio bloqueio inundando o Map com chaves unicas.
test("bucket ja bloqueado nao e evictado por flood de chaves novas", () => {
  resetRateLimitsForTests();
  const victim = "login:email:alvo@exemplo.test";
  const now = Date.now();

  for (let attempt = 0; attempt < 5; attempt += 1) {
    consumeRateLimit({ key: victim, max: 5, window: "15m", now });
  }
  assert.equal(consumeRateLimit({ key: victim, max: 5, window: "15m", now }), false);

  // Flood: chaves distintas o bastante para passar do teto de buckets, todas com
  // janela mais curta que a da vitima (logo, expiram antes dela).
  for (let index = 0; index < 15_000; index += 1) {
    consumeRateLimit({ key: `login:email:flood-${index}@exemplo.test`, max: 5, window: "1m", now });
  }

  // A eviccao roda antes da insercao, entao o teto observavel e MAX_BUCKETS + 1.
  // O ponto do teste e que o Map ficou limitado E o alvo sobreviveu a ele.
  const bucketCount = getRateLimitBucketCountForTests();
  assert.ok(bucketCount <= 10_001, `buckets sem limite: ${bucketCount}`);
  assert.ok(bucketCount < 15_000, `eviccao nao ocorreu: ${bucketCount}`);
  // O alvo continua bloqueado: o flood nao devolveu tentativas a ele.
  assert.equal(consumeRateLimit({ key: victim, max: 5, window: "15m", now }), false);
  resetRateLimitsForTests();
});

// Item 8 — comparacao de CSRF em tempo constante, alinhada ao resto do codebase.
test("CSRF valida o token correto e recusa divergentes sem usar ===", () => {
  const token = csrfService.generateToken();
  const hash = csrfService.hashToken(token);

  assert.equal(csrfService.verifyToken(token, hash), true);
  assert.equal(csrfService.verifyToken(csrfService.generateToken(), hash), false);
  assert.equal(csrfService.verifyToken(undefined, hash), false);
  assert.equal(csrfService.verifyToken(token, null), false);
  // Comprimentos diferentes nao podem lancar em timingSafeEqual.
  assert.equal(csrfService.verifyToken(token, "curto"), false);
});

// Item 11 — a chave HMAC de eventos de seguranca nunca pode ser derivada de
// DATABASE_URL (ou de qualquer outra credencial existente).
test("HMAC de eventos de seguranca nao deriva de DATABASE_URL", () => {
  const previousKey = env.SECURITY_EVENT_HMAC_KEY;
  const previousUrl = env.DATABASE_URL;
  env.SECURITY_EVENT_HMAC_KEY = undefined;
  try {
    const before = securityEventsService.hashSensitiveValue("pessoa@exemplo.test");
    // Trocar a URL do banco nao pode mudar o hash: se mudasse, a chave estaria
    // sendo derivada dela.
    env.DATABASE_URL = "postgresql://outro:outrasenha@localhost:5432/outro";
    const after = securityEventsService.hashSensitiveValue("pessoa@exemplo.test");
    assert.equal(before, after);
    assert.notEqual(before, securityEventsService.hashSensitiveValue("outra@exemplo.test"));
  } finally {
    env.SECURITY_EVENT_HMAC_KEY = previousKey;
    env.DATABASE_URL = previousUrl;
  }
});

// Item 13 — receivedAt precisa estar preso ao relogio do servidor, para que a
// posse do segredo do webhook nao permita preencher uma temporada inteira de uma
// vez variando o discriminador de dedup.
test("webhook de missao recusa receivedAt fora da janela de tolerancia", () => {
  const now = Date.UTC(2026, 8, 8, 12, 0, 0);
  const skewMs = 10 * 60 * 1000;

  assert.equal(isReceivedAtWithinWindow(new Date(now).toISOString(), now, skewMs), true);
  assert.equal(isReceivedAtWithinWindow(new Date(now - 5 * 60_000).toISOString(), now, skewMs), true);
  // Backfill de uma temporada inteira e exatamente o cenario abusivo.
  assert.equal(isReceivedAtWithinWindow(new Date(now - 30 * 86_400_000).toISOString(), now, skewMs), false);
  assert.equal(isReceivedAtWithinWindow(new Date(now + 60 * 60_000).toISOString(), now, skewMs), false);
  // Ausente ou nao-parseavel mantem o comportamento anterior (nao e ataque).
  assert.equal(isReceivedAtWithinWindow(undefined, now, skewMs), true);
  assert.equal(isReceivedAtWithinWindow("2026/09/08 09:00:00 horario do jogo", now, skewMs), true);
});

// Item 17 — o payload do desafio de reCAPTCHA (verificador Argon2id + e-mail)
// fica cifrado em repouso, e desafios antigos em claro continuam legiveis.
test("payload do desafio de reCAPTCHA e cifrado em repouso", () => {
  const payload = {
    purpose: "register" as const,
    gameLogin: "jogador",
    emailNormalized: "pessoa@exemplo.test",
    passwordHash: "$argon2id$v=19$m=19456,t=2,p=1$verificador"
  };

  const envelope = { enc: encryptSensitiveJson(payload) };
  assert.ok(!JSON.stringify(envelope).includes("pessoa@exemplo.test"));
  assert.ok(!JSON.stringify(envelope).includes("$argon2id$"));
  assert.deepEqual(readChallengePayload(envelope), payload);
  // Compatibilidade com desafios criados antes da mudanca.
  assert.deepEqual(readChallengePayload(payload), payload);
});

// Item 1 da auditoria — reportado como "changePassword nunca revoga sessoes".
// Na verdade o ramo padrao de synchronize() (usado justamente quando nao ha
// siteMutation, que e o caso de changePassword) ja revoga TODAS as sessoes
// ativas. Este teste trava esse comportamento para que a regressao nao passe
// despercebida: um cookie roubado nao pode sobreviver a troca de senha.
test("troca de senha revoga todas as sessoes ativas do usuario", async () => {
  const userId = "00000000-0000-0000-0000-0000000000a1";
  const originalTransaction = prisma.$transaction;
  let sessionRevocation: { where: Record<string, unknown>; data: Record<string, unknown> } | null = null;

  const currentPassword = "Old@2026aa";
  const passwordHash = await passwordService.hashPassword(currentPassword);

  prisma.$transaction = (async (callback: (tx: unknown) => unknown) =>
    callback({
      $executeRaw: async () => 0,
      user: {
        findUnique: async () => ({ id: userId, passwordHash, emailVerifiedAt: new Date() }),
        update: async () => ({})
      },
      gameAccount: {
        findFirst: async () => ({ gameLogin: "jogador", gameAccountId: 42 }),
        updateMany: async () => ({ count: 0 })
      },
      passwordResetToken: { updateMany: async () => ({ count: 0 }) },
      session: {
        updateMany: async (args: { where: Record<string, unknown>; data: Record<string, unknown> }) => {
          sessionRevocation = args;
          return { count: 3 };
        }
      }
    })) as unknown as typeof prisma.$transaction;

  mock.method(securityEventsService, "record", async () => undefined);
  mock.method(gameAccountService, "getPasswordSnapshot", async () => ({
    gameLogin: "jogador",
    gameAccountId: 42
  }));
  mock.method(gameAccountService, "updatePasswordHash", async () => undefined);

  try {
    const result = await passwordSynchronizationService.synchronize({
      userId,
      currentPassword,
      newPassword: "Royal@2026",
      source: "SITE_CHANGE",
      requestInfo: {}
    });

    assert.notEqual(sessionRevocation, null);
    const revocation = sessionRevocation as unknown as {
      where: Record<string, unknown>;
      data: Record<string, unknown>;
    };
    assert.deepEqual(revocation.where, { userId, revokedAt: null });
    assert.equal(revocation.data.revokedReason, "password_change");
    assert.ok(revocation.data.revokedAt instanceof Date);
    assert.equal(result.revokedSessions, 3);
  } finally {
    prisma.$transaction = originalTransaction;
    mock.restoreAll();
  }
});

// Item 7 — corte por inatividade, complementar ao TTL absoluto.
test("corte de inatividade da sessao respeita SESSION_IDLE_TIMEOUT_HOURS", () => {
  const previous = env.SESSION_IDLE_TIMEOUT_HOURS;
  env.SESSION_IDLE_TIMEOUT_HOURS = 48;
  try {
    const now = new Date("2026-09-08T12:00:00.000Z");
    assert.equal(getIdleCutoff(now).toISOString(), "2026-09-06T12:00:00.000Z");
  } finally {
    env.SESSION_IDLE_TIMEOUT_HOURS = previous;
  }
});
