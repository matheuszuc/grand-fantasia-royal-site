import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { authService } from "./auth.service.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { emailService } from "../email/email.service.js";
import { recaptchaService } from "../security/recaptcha.service.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { usersService } from "../users/users.service.js";
import { usersRepository } from "../users/users.repository.js";
import { invitationsService } from "../invitations/invitations.service.js";
import { tokenService } from "../security/token.service.js";

// Prisma model delegates are Proxies without own property descriptors, so
// t.mock.method() cannot hook them. Define the stub directly and restore after.
function stubDelegate<T extends object>(
  t: TestContext,
  delegate: T,
  method: keyof T & string,
  implementation: (...args: any[]) => unknown
) {
  const original = delegate[method];
  const mocked = t.mock.fn(implementation);
  Object.defineProperty(delegate, method, { value: mocked, configurable: true, writable: true });
  t.after(() => {
    Object.defineProperty(delegate, method, { value: original, configurable: true, writable: true });
  });
  return mocked;
}

test("registration sends a code; immediate resend preserves it with a generic response; expiry sends again", async (t) => {
  t.mock.timers.enable({ apis: ["Date"], now: new Date("2026-09-09T12:00:00Z") });
  const previous = env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS;
  env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS = 60;
  const user = { id: "test-user", email: "test@gmail.com", name: "newplayer", status: "active", role: "USER", emailVerifiedAt: null };
  const tokens: Array<{ createdAt: Date; codeHash: string }> = [];
  t.mock.method(recaptchaService, "verify", async () => ({ outcome: "pass" }));
  t.mock.method(invitationsService, "resolveCode", async () => null);
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => null);
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => null);
  t.mock.method(passwordSynchronizationService, "createSynchronizedAccount", async () => user);
  t.mock.method(usersService, "findByEmail", async () => user);
  t.mock.method(securityEventsService, "record", async () => {});
  stubDelegate(t, prisma, "$executeRaw", async () => 0);
  stubDelegate(t, prisma, "$transaction", async (callback: (tx: unknown) => unknown) => callback(prisma));
  const invalidate = stubDelegate(t, prisma.emailVerificationToken, "updateMany", async () => ({ count: 0 }));
  stubDelegate(t, prisma.emailVerificationToken, "create", async ({ data }: { data: { codeHash: string } }) => {
    const token = { ...data, createdAt: new Date() };
    tokens.push(token);
    return token;
  });
  stubDelegate(t, prisma.emailVerificationToken, "findMany", async () => [...tokens].reverse());
  const send = t.mock.method(emailService, "sendVerificationEmail", async () => {});
  try {
    await authService.register({ name: "newplayer", email: user.email, password: "Royal!Test882", termsAccepted: true }, {});
    assert.equal(send.mock.callCount(), 1);
    const firstCode = send.mock.calls[0]!.arguments[0]!.verificationCode;
    assert.match(firstCode, /^\d{6,8}$/);
    assert.equal(tokens[0]!.codeHash, tokenService.hashShortCode(firstCode));
    t.mock.timers.tick(15_000);
    const blocked = await authService.resendVerification({ email: user.email }, {});
    assert.equal(blocked.code, "PENDING_VERIFICATION", "cooldown must not reveal a pending account");
    assert.equal(blocked.retryAfterSeconds, 60);
    assert.doesNotMatch(blocked.message, /Aguarde/);
    assert.equal(send.mock.callCount(), 1);
    assert.equal(invalidate.mock.callCount(), 1, "cooldown must not invalidate the original code");
    t.mock.timers.tick(45_000);
    const resent = await authService.resendVerification({ email: user.email }, {});
    assert.equal(resent.retryAfterSeconds, 60);
    assert.equal(send.mock.callCount(), 2);
    assert.equal(tokens.length, 2);
    assert.equal(tokens[1]!.codeHash, tokenService.hashShortCode(send.mock.calls[1]!.arguments[0]!.verificationCode));
    const again = await authService.resendVerification({ email: user.email }, {});
    assert.equal(again.retryAfterSeconds, 60);
    assert.equal(send.mock.callCount(), 2);
  } finally {
    env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS = previous;
  }
});
