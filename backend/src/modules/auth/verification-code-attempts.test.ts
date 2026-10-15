import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { authService } from "./auth.service.js";

type TokenFactory = {
  createEmailVerificationToken(user: unknown, requestInfo: unknown, tx: unknown): Promise<{ code: string }>;
};

// Auditoria 14/10 — o contador de codigos errados era por token; como o reenvio cria
// um token novo com contador zerado, reenviar liberava mais 5 tentativas a cada vez.
test("reenvio do codigo nao zera as tentativas: limite total por usuario", async (t) => {
  const userId = randomUUID();
  const email = `v${userId.slice(0, 8)}@gmail.com`;
  const user = await prisma.user.create({ data: { id: userId, name: `v${userId.slice(0, 8)}`, email,
    emailNormalized: email, passwordHash: "x", status: "active" } });
  t.after(() => prisma.user.deleteMany({ where: { id: userId } }));
  t.mock.method(securityEventsService, "record", async () => {});
  const activate = t.mock.method(passwordSynchronizationService, "activatePendingGameAccount", async () => {});
  const factory = authService as unknown as TokenFactory;
  const issue = () => prisma.$transaction((tx) => factory.createEmailVerificationToken(user, {}, tx));
  const wrongCode = (code: string) => (code === "00000000" ? "11111111" : "00000000").slice(0, code.length);
  const attempt = (code: string) => authService.verifyEmailCode({ email, code }, {});
  const rejected = async (code: string) => {
    // Mesma resposta publica para codigo errado e limite esgotado.
    await assert.rejects(attempt(code), { code: "INVALID_OR_EXPIRED_TOKEN", message: "Código inválido ou expirado." });
  };

  const first = await issue();
  assert.match(first.code, /^\d{6,8}$/);
  for (let index = 0; index < 3; index += 1) await rejected(wrongCode(first.code));

  // Reenvio: o novo token herda as 3 falhas; sobram apenas 2.
  const second = await issue();
  const tokens = await prisma.emailVerificationToken.findMany({ where: { userId, usedAt: null } });
  assert.equal(tokens.length, 1);
  assert.equal(tokens[0]!.codeAttemptCount, 3);
  for (let index = 0; index < 2; index += 1) await rejected(wrongCode(second.code));

  // Limite total atingido: nem outro reenvio nem o codigo certo liberam tentativas.
  const third = await issue();
  await rejected(third.code);
  assert.equal(activate.mock.callCount(), 0);
  const failures = await prisma.emailVerificationToken.findMany({ where: { userId } });
  assert.ok(failures.every((token) => token.codeAttemptCount <= 5));
});

test("fora da janela de 24h o contador recomeca e o codigo certo funciona", async (t) => {
  const userId = randomUUID();
  const email = `w${userId.slice(0, 8)}@gmail.com`;
  const user = await prisma.user.create({ data: { id: userId, name: `w${userId.slice(0, 8)}`, email,
    emailNormalized: email, passwordHash: "x", status: "active" } });
  t.after(() => prisma.user.deleteMany({ where: { id: userId } }));
  t.mock.method(securityEventsService, "record", async () => {});
  const activate = t.mock.method(passwordSynchronizationService, "activatePendingGameAccount", async () => {});
  await prisma.emailVerificationToken.create({ data: { userId, tokenHash: randomUUID(), codeHash: "old",
    codeAttemptCount: 5, expiresAt: new Date(Date.now() - 1000), createdAt: new Date(Date.now() - 25 * 3_600_000) } });
  const factory = authService as unknown as TokenFactory;
  const fresh = await prisma.$transaction((tx) => factory.createEmailVerificationToken(user, {}, tx));

  const result = await authService.verifyEmailCode({ email, code: fresh.code }, {});
  assert.equal(result.code, "EMAIL_VERIFIED");
  assert.equal(activate.mock.callCount(), 1);
});
