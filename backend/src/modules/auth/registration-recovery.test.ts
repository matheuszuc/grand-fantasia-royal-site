import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma, type User } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { emailService } from "../email/email.service.js";
import { invitationsService } from "../invitations/invitations.service.js";
import { passwordService } from "../security/password.service.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
import { recaptchaService } from "../security/recaptcha.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { usersRepository } from "../users/users.repository.js";
import { authService } from "./auth.service.js";

function stubDelegate<T extends object>(
  t: TestContext,
  delegate: T,
  method: keyof T & string,
  implementation: (...args: any[]) => unknown
) {
  const original = delegate[method];
  const mocked = t.mock.fn(implementation);
  Object.defineProperty(delegate, method, { value: mocked, configurable: true, writable: true });
  t.after(() => Object.defineProperty(delegate, method, { value: original, configurable: true, writable: true }));
  return mocked;
}

const pendingUser = {
  id: "10000000-0000-4000-8000-000000000001",
  name: "newplayer",
  email: "user@example.com",
  emailNormalized: "user@example.com",
  passwordHash: "stored-password-hash",
  role: "USER",
  status: "pending_verification",
  emailVerifiedAt: null,
  failedLoginCount: 0,
  lastFailedLoginAt: null,
  lockedUntil: null,
  lastLoginAt: null,
  discordUserId: null,
  discordUsername: null,
  discordGlobalName: null,
  discordAvatar: null,
  discordLinkedAt: null,
  avatarKey: null,
  termsAcceptedAt: new Date(),
  createdAt: new Date(),
  updatedAt: new Date()
} satisfies User;

const input = {
  name: "newplayer",
  email: " USER@example.com ",
  password: "Royal!Test882",
  termsAccepted: true
};

function mockRegistrationBase(t: TestContext) {
  t.mock.method(recaptchaService, "verify", async () => ({ outcome: "pass" as const }));
  t.mock.method(invitationsService, "resolveCode", async () => null);
  t.mock.method(securityEventsService, "record", async () => {});
}

test("same pending e-mail, login and password resumes verification without creating records", async (t) => {
  mockRegistrationBase(t);
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => pendingUser);
  t.mock.method(passwordService, "verifyPassword", async () => true);
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => ({ userId: pendingUser.id, gameLogin: "newplayer", createdAt: new Date() }));
  stubDelegate(t, prisma.emailVerificationToken, "findFirst", async () => ({ id: "valid-token" }));
  const resend = t.mock.method(authService, "requestEmailVerificationForUser", async () => ({ sent: false, retryAfterSeconds: 42 }));
  const create = t.mock.method(passwordSynchronizationService, "createSynchronizedAccount", async () => pendingUser);

  const result = await authService.register(input, {});
  assert.deepEqual(result, { pendingVerification: true, code: "PENDING_VERIFICATION", retryAfterSeconds: 42 });
  assert.equal(resend.mock.callCount(), 1);
  assert.equal(create.mock.callCount(), 0);
});

test("pending account without a usable token gets a fresh verification attempt", async (t) => {
  mockRegistrationBase(t);
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => pendingUser);
  t.mock.method(passwordService, "verifyPassword", async () => true);
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => ({ userId: pendingUser.id, gameLogin: "newplayer", createdAt: new Date() }));
  const findToken = stubDelegate(t, prisma.emailVerificationToken, "findFirst", async () => null);
  const resend = t.mock.method(authService, "requestEmailVerificationForUser", async () => ({ sent: true, retryAfterSeconds: 60 }));

  const result = await authService.register(input, {});
  assert.deepEqual(result, { pendingVerification: true, code: "PENDING_WITHOUT_VALID_TOKEN", retryAfterSeconds: 60 });
  assert.equal(resend.mock.callCount(), 1, "resuming registration must use the same quota-protected sender");
  const tokenWhere = findToken.mock.calls[0]!.arguments[0]!.where;
  assert.equal(tokenWhere.usedAt, null);
  assert.deepEqual(tokenWhere.codeAttemptCount, { lt: 5 });
  assert.ok(tokenWhere.expiresAt.gt instanceof Date);
});

test("an existing active e-mail is indistinguishable from a pending registration", async (t) => {
  mockRegistrationBase(t);
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => ({
    ...pendingUser,
    status: "active",
    emailVerifiedAt: new Date()
  }));
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.securityEvent, "findFirst", async () => null);
  const notice = t.mock.method(emailService, "sendExistingAccountEmail", async () => {});

  const result = await authService.register(input, {});
  assert.deepEqual(result, {
    pendingVerification: true,
    code: "PENDING_VERIFICATION",
    retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS
  });
  assert.equal(notice.mock.callCount(), 1);
});

test("pending account with a different password gets the same generic pending response", async (t) => {
  mockRegistrationBase(t);
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => pendingUser);
  t.mock.method(passwordService, "verifyPassword", async () => false);
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => ({ userId: pendingUser.id, gameLogin: "newplayer", createdAt: new Date() }));

  const result = await authService.register(input, {});
  assert.deepEqual(result, {
    pendingVerification: true,
    code: "PENDING_VERIFICATION",
    retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS
  });
});

test("pending and linked game logins use distinct safe codes", async (t) => {
  mockRegistrationBase(t);
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => null);
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => ({ id: "linked" }));
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => null);
  await assert.rejects(() => authService.register(input, {}), (error: unknown) => error instanceof AppError && error.code === "GAME_LOGIN_LINKED");
});

test("a game login reserved by another pending registration uses GAME_LOGIN_PENDING", async (t) => {
  mockRegistrationBase(t);
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => null);
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => ({ userId: "other", gameLogin: "newplayer", createdAt: new Date() }));
  await assert.rejects(() => authService.register(input, {}), (error: unknown) => error instanceof AppError && error.code === "GAME_LOGIN_PENDING");
});

test("Prisma P2002 is converted to a coherent conflict instead of 500", async (t) => {
  mockRegistrationBase(t);
  let lookup = 0;
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => (++lookup === 1 ? null : pendingUser));
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => null);
  t.mock.method(passwordSynchronizationService, "createSynchronizedAccount", async () => {
    throw new Prisma.PrismaClientKnownRequestError("unique collision", { code: "P2002", clientVersion: "test" });
  });

  await assert.rejects(() => authService.register(input, {}), (error: unknown) => error instanceof AppError && error.code === "CONFLICT");
});

test("failed e-mail delivery invalidates the code while retaining the quota record", async (t) => {
  stubDelegate(t, prisma.emailVerificationToken, "findMany", async () => []);
  const update = stubDelegate(t, prisma.emailVerificationToken, "updateMany", async () => ({ count: 1 }));
  stubDelegate(t, prisma.emailVerificationToken, "create", async () => ({ id: "failed-token" }));
  stubDelegate(t, prisma, "$executeRaw", async () => 0);
  stubDelegate(t, prisma, "$transaction", async (callback: (tx: unknown) => unknown) => callback(prisma));
  t.mock.method(emailService, "sendVerificationEmail", async () => { throw new Error("provider unavailable"); });

  await assert.rejects(
    () => authService.requestEmailVerificationForUser(pendingUser, {}),
    (error: unknown) => error instanceof AppError && error.code === "EMAIL_DELIVERY_FAILED_AFTER_CREATE"
  );
  assert.equal(update.mock.callCount(), 2);
  assert.deepEqual(update.mock.calls[1]!.arguments[0]!.where, { id: "failed-token", usedAt: null });
});
