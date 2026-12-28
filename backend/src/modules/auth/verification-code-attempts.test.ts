import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { emailService } from "../email/email.service.js";
import { prisma } from "../../database/prisma.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { authService } from "./auth.service.js";

for (const resend of [false, true]) {
  test(resend ? "reenvio substitui o codigo anterior e aceita o novo" : "primeiro codigo recebido confirma o email", async (t) => {
    const userId = randomUUID();
    const name = "v" + userId.slice(0, 8);
    const email = name + "@gmail.com";
    const user = await prisma.user.create({ data: { id: userId, name, email,
      emailNormalized: email, passwordHash: "x", status: "pending_verification" } });
    t.after(() => prisma.user.deleteMany({ where: { id: userId } }));
    t.mock.method(securityEventsService, "record", async () => {});
    const activate = t.mock.method(passwordSynchronizationService, "activatePendingGameAccount", async () => {});
    const send = t.mock.method(emailService, "sendVerificationEmail", async () => {});
    const attempt = (code: string) => authService.verifyEmailCode({ email, code }, {});
    const issue = async () => {
      assert.equal((await authService.requestEmailVerificationForUser(user, {})).sent, true);
      return send.mock.calls.at(-1)!.arguments[0]!.verificationCode;
    };
    const first = await issue();
    if (resend) {
      assert.equal((await authService.requestEmailVerificationForUser(user, {})).sent, false);
      assert.equal(send.mock.callCount(), 1);
      await ageTokens(userId);
      const second = await issue();
      if (first !== second) await assert.rejects(attempt(first), { code: "INVALID_OR_EXPIRED_TOKEN" });
      assert.equal((await attempt(second)).code, "EMAIL_VERIFIED");
    } else {
      assert.equal((await attempt(first)).code, "EMAIL_VERIFIED");
    }
    assert.equal(activate.mock.callCount(), 1);
  });
}

function ageTokens(userId: string) {
  return prisma.emailVerificationToken.updateMany({ where: { userId },
    data: { createdAt: new Date(Date.now() - 120_000) } });
}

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
  const send = t.mock.method(emailService, "sendVerificationEmail", async () => {});
  const issue = async () => {
    await ageTokens(userId);
    assert.equal((await authService.requestEmailVerificationForUser(user, {})).sent, true);
    return { code: send.mock.calls.at(-1)!.arguments[0]!.verificationCode };
  };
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
  await rejected(second.code);
  await ageTokens(userId);
  const blocked = await authService.requestEmailVerificationForUser(user, {});
  assert.equal(blocked.sent, false);
  assert.equal(send.mock.callCount(), 2);
  assert.equal(activate.mock.callCount(), 0);
  const failures = await prisma.emailVerificationToken.findMany({ where: { userId } });
  assert.equal(failures.length, 2);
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
  const send = t.mock.method(emailService, "sendVerificationEmail", async () => {});
  assert.equal((await authService.requestEmailVerificationForUser(user, {})).sent, true);
  const code = send.mock.calls[0]!.arguments[0]!.verificationCode;
  const result = await authService.verifyEmailCode({ email, code }, {});
  assert.equal(result.code, "EMAIL_VERIFIED");
  assert.equal(activate.mock.callCount(), 1);
});
