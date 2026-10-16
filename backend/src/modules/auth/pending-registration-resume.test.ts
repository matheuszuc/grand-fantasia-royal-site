import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { User } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { emailService, buildRegistrationResumeEmail } from "../email/email.service.js";
import { createGamePasswordHash, gameAccountService } from "../game-account/game-account.service.js";
import { invitationsService } from "../invitations/invitations.service.js";
import { passwordService } from "../security/password.service.js";
import {
  passwordSynchronizationService,
  PENDING_REGISTRATION_TTL_MS,
  REGISTRATION_RESERVATION_EXPIRED
} from "../security/password-synchronization.service.js";
import { decryptPendingGamePasswordHash } from "../security/pending-game-account-crypto.js";
import { recaptchaService } from "../security/recaptcha.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { usersRepository } from "../users/users.repository.js";
import { usersService } from "../users/users.service.js";
import { authService } from "./auth.service.js";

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
  t.after(() => Object.defineProperty(delegate, method, { value: original, configurable: true, writable: true }));
  return mocked;
}

const PASSWORD = "Royal!Test882";

const pendingUser = {
  id: "10000000-0000-4000-8000-000000000002",
  name: "oldbeta",
  email: "beta@example.com",
  emailNormalized: "beta@example.com",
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

type Reservation = { userId: string; gameLogin: string; createdAt: Date } | null;

// Wires resendVerification for one account and reports what it did.
function mockResend(t: TestContext, user: User | null, reservation: Reservation, options: { sendFails?: boolean } = {}) {
  t.mock.method(usersService, "findByEmail", async () => user);
  stubDelegate(t, prisma.gameAccount, "findFirst", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => reservation);
  const invalidate = stubDelegate(t, prisma.emailVerificationToken, "updateMany", async () => ({ count: 1 }));
  stubDelegate(t, prisma.securityEvent, "findFirst", async () => null);
  const verification = t.mock.method(authService, "requestEmailVerificationForUser", async () => ({ sent: true, retryAfterSeconds: 60 }));
  const resume = t.mock.method(emailService, "sendRegistrationResumeEmail", async () => {
    if (options.sendFails) throw new Error("provider unavailable");
  });
  const events = t.mock.method(securityEventsService, "record", async () => {});
  return { invalidate, verification, resume, events };
}

const expiredAt = () => new Date(Date.now() - PENDING_REGISTRATION_TTL_MS - 60_000);

test("A. pending with a valid reservation resends the verification code normally", async (t) => {
  const { verification, resume, invalidate } = mockResend(t, pendingUser, { userId: pendingUser.id, gameLogin: "oldbeta", createdAt: new Date() });

  const result = await authService.resendVerification({ email: pendingUser.email }, {});
  assert.deepEqual(result, authService.resendVerificationGenericResponse());
  assert.equal(verification.mock.callCount(), 1);
  assert.equal(resume.mock.callCount(), 0);
  assert.equal(invalidate.mock.callCount(), 0);
});

for (const [label, reservation, reason] of [
  ["B. pending without reservation", null, "REGISTRATION_RESERVATION_MISSING"],
  ["C. pending with reservation older than 48h", { userId: pendingUser.id, gameLogin: "oldbeta", createdAt: expiredAt() }, "REGISTRATION_RESERVATION_EXPIRED"]
] as const) {
  test(`${label} gets a resume e-mail instead of an unusable code`, async (t) => {
    const { verification, resume, invalidate, events } = mockResend(t, pendingUser, reservation);

    const result = await authService.resendVerification({ email: pendingUser.email, lang: "en-US" }, { ip: "203.0.113.9" });
    assert.deepEqual(result, authService.resendVerificationGenericResponse());
    assert.equal(verification.mock.callCount(), 0, "must not create a verification token that can never activate");
    assert.deepEqual(invalidate.mock.calls[0]!.arguments[0]!.where, { userId: pendingUser.id, usedAt: null });
    assert.ok(invalidate.mock.calls[0]!.arguments[0]!.data.usedAt instanceof Date, "old codes are marked used, not deleted");

    assert.equal(resume.mock.callCount(), 1);
    const [to, link, lang] = resume.mock.calls[0]!.arguments as unknown as [string, string, string];
    assert.equal(to, pendingUser.email);
    assert.equal(new URL(link).pathname, "/register");
    assert.equal(new URL(link).search, "", "the resume link must not carry tokens or credentials");
    assert.equal(lang, "en-US");

    const event = events.mock.calls.find((call) => call.arguments[0]!.eventType === "EMAIL_VERIFICATION_RESEND_REQUIRES_REGISTRATION_RESUME");
    assert.ok(event);
    assert.deepEqual(event.arguments[0]!.metadata, { reason, invalidatedTokens: 1, resumeEmailSent: true, throttled: false });
  });
}

test("resume e-mail is throttled and a delivery failure keeps the generic response", async (t) => {
  const { resume, events } = mockResend(t, pendingUser, null, { sendFails: true });
  const result = await authService.resendVerification({ email: pendingUser.email }, {});
  assert.deepEqual(result, authService.resendVerificationGenericResponse());
  assert.equal(resume.mock.callCount(), 1);
  assert.equal((events.mock.calls.at(-1)!.arguments[0]!.metadata as Record<string, unknown>).resumeEmailSent, false);

  stubDelegate(t, prisma.securityEvent, "findFirst", async () => ({ id: "recent" }));
  await authService.resendVerification({ email: pendingUser.email }, {});
  assert.equal(resume.mock.callCount(), 1, "a recent resume e-mail must not be sent again");
  assert.equal((events.mock.calls.at(-1)!.arguments[0]!.metadata as Record<string, unknown>).throttled, true);
});

test("D. public response is identical for unknown, verified and expired-pending e-mails", async (t) => {
  const responses: Array<{ code?: string }> = [];
  for (const user of [null, { ...pendingUser, status: "active", emailVerifiedAt: new Date() }, pendingUser]) {
    await t.test(user ? user.status : "unknown", async (st) => {
      mockResend(st, user as User | null, null);
      responses.push(await authService.resendVerification({ email: pendingUser.email }, {}));
    });
  }
  assert.equal(responses.length, 3);
  assert.deepEqual(responses[0], responses[1]);
  assert.deepEqual(responses[0], responses[2]);
  assert.equal(responses[0]!.code, "PENDING_VERIFICATION");
});

function mockRegister(t: TestContext, passwordMatches: (hash: string, password: string) => boolean) {
  t.mock.method(recaptchaService, "verify", async () => ({ outcome: "pass" as const }));
  t.mock.method(invitationsService, "resolveCode", async () => null);
  t.mock.method(securityEventsService, "record", async () => {});
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => pendingUser);
  t.mock.method(passwordService, "verifyPassword", async (hash: string, password: string) => passwordMatches(hash, password));
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.emailVerificationToken, "findFirst", async () => null);
  const renew = t.mock.method(passwordSynchronizationService, "renewPendingRegistration", async () => {});
  const create = t.mock.method(passwordSynchronizationService, "createSynchronizedAccount", async () => pendingUser);
  const verification = t.mock.method(authService, "requestEmailVerificationForUser", async () => ({ sent: true, retryAfterSeconds: 60 }));
  return { renew, create, verification };
}

const registerInput = (password = PASSWORD) => ({ name: "oldbeta", email: pendingUser.email, password, termsAccepted: true });

test("E. same e-mail, login and password recreates the reservation and sends a new code", async (t) => {
  const { renew, create, verification } = mockRegister(t, (_hash, password) => password === PASSWORD);

  const result = await authService.register(registerInput(), {});
  assert.deepEqual(result, { pendingVerification: true, code: "PENDING_WITHOUT_VALID_TOKEN", retryAfterSeconds: 60 });
  assert.equal(renew.mock.callCount(), 1);
  assert.deepEqual(renew.mock.calls[0]!.arguments.slice(1), ["oldbeta", PASSWORD]);
  assert.equal(create.mock.callCount(), 0, "resume must not create a second user");
  assert.equal(verification.mock.callCount(), 1);
});

test("F. a wrong password does not recreate the reservation and stays generic", async (t) => {
  const { renew, verification } = mockRegister(t, () => false);

  const result = await authService.register(registerInput("Wrong!Pass991"), {});
  assert.deepEqual(result, {
    pendingVerification: true,
    code: "PENDING_VERIFICATION",
    retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS
  });
  assert.equal(renew.mock.callCount(), 0);
  assert.equal(verification.mock.callCount(), 0);
});

// Minimal transaction client for renew -> activate against in-memory rows.
function memoryStore(t: TestContext, initial: { pending: Record<string, any> | null }) {
  const state = {
    pending: initial.pending,
    gameAccount: null as Record<string, unknown> | null,
    user: { ...pendingUser } as Record<string, unknown>,
    tokens: [{ id: "token-1", userId: pendingUser.id, usedAt: null as Date | null }]
  };
  const tx = {
    $executeRaw: async () => 0,
    user: {
      findUnique: async () => state.user,
      update: async ({ data }: { data: Record<string, unknown> }) => (state.user = { ...state.user, ...data })
    },
    pendingGameAccount: {
      deleteMany: async () => ({ count: 0 }),
      findUnique: async () => state.pending,
      upsert: async ({ create, update }: { create: Record<string, unknown>; update: Record<string, unknown> }) =>
        (state.pending = state.pending ? { ...state.pending, ...update } : create),
      delete: async () => { state.pending = null; return {}; }
    },
    gameAccount: {
      findFirst: async () => state.gameAccount,
      create: async ({ data }: { data: Record<string, unknown> }) => (state.gameAccount = data)
    },
    emailVerificationToken: {
      findFirst: async () => {
        const token = state.tokens.find((row) => !row.usedAt);
        return token ? { ...token, user: state.user } : null;
      },
      update: async ({ where, data }: { where: { id: string }; data: { usedAt: Date } }) => {
        state.tokens.find((row) => row.id === where.id)!.usedAt = data.usedAt;
        return {};
      },
      updateMany: async ({ data }: { data: { usedAt: Date } }) => {
        const open = state.tokens.filter((row) => !row.usedAt);
        open.forEach((row) => (row.usedAt = data.usedAt));
        return { count: open.length };
      }
    }
  };
  stubDelegate(t, prisma, "$transaction", async (callback: (client: unknown) => unknown) => callback(tx));
  stubDelegate(t, prisma.emailVerificationToken, "updateMany", tx.emailVerificationToken.updateMany);
  const events = t.mock.method(securityEventsService, "record", async () => {});
  return { state, events };
}

test("G. confirmation after resuming creates the game account and activates the user", async (t) => {
  const { state } = memoryStore(t, { pending: null });
  const createAccount = t.mock.method(gameAccountService, "createAccount", async () => ({ gameLogin: "oldbeta", gameAccountId: "77" }));

  await passwordSynchronizationService.renewPendingRegistration(pendingUser, "oldbeta", PASSWORD);
  assert.ok(state.pending, "a new reservation exists");
  assert.equal(decryptPendingGamePasswordHash(state.pending.encryptedPasswordHash), createGamePasswordHash(PASSWORD));
  state.tokens.push({ id: "token-2", userId: pendingUser.id, usedAt: null });

  const user = await passwordSynchronizationService.activatePendingGameAccount({ userId: pendingUser.id, verificationTokenId: "token-2", requestInfo: {} });
  assert.equal(createAccount.mock.callCount(), 1);
  assert.equal(createAccount.mock.calls[0]!.arguments[0]!.passwordHash, createGamePasswordHash(PASSWORD));
  assert.equal(state.gameAccount?.status, "linked");
  assert.equal(state.pending, null);
  assert.ok(user.emailVerifiedAt instanceof Date);
  assert.equal(user.status, "active");
});

for (const [label, pending] of [
  ["missing", null],
  ["expired", { userId: pendingUser.id, gameLogin: "oldbeta", encryptedPasswordHash: "x", createdAt: expiredAt() }]
] as const) {
  test(`H. a valid code with a ${label} reservation is logged as ${REGISTRATION_RESERVATION_EXPIRED}`, async (t) => {
    const { state, events } = memoryStore(t, { pending });
    const createAccount = t.mock.method(gameAccountService, "createAccount", async () => ({ gameLogin: "oldbeta", gameAccountId: "1" }));

    await assert.rejects(
      () => passwordSynchronizationService.activatePendingGameAccount({ userId: pendingUser.id, verificationTokenId: "token-1", requestInfo: {} }),
      (error: unknown) => error instanceof AppError && error.code === "INVALID_OR_EXPIRED_TOKEN"
    );
    assert.equal(createAccount.mock.callCount(), 0, "no game account without the user's password");
    const failure = events.mock.calls.find((call) => call.arguments[0]!.eventType === "PASSWORD_SYNC_FAILED");
    assert.equal((failure!.arguments[0]!.metadata as Record<string, unknown>).reason, REGISTRATION_RESERVATION_EXPIRED);
    assert.equal((failure!.arguments[0]!.metadata as Record<string, unknown>).source, "REGISTER");
    assert.ok(state.tokens.every((row) => row.usedAt), "outstanding codes are invalidated");
    assert.equal(state.user.status, "pending_verification");
  });
}

test("H. a genuinely unknown token keeps INVALID_OR_EXPIRED_TOKEN as the reason", async (t) => {
  const { state, events } = memoryStore(t, { pending: null });
  state.tokens = [];
  await assert.rejects(() => passwordSynchronizationService.activatePendingGameAccount({ userId: pendingUser.id, verificationTokenId: "nope", requestInfo: {} }));
  const failure = events.mock.calls.find((call) => call.arguments[0]!.eventType === "PASSWORD_SYNC_FAILED");
  assert.equal((failure!.arguments[0]!.metadata as Record<string, unknown>).reason, "INVALID_OR_EXPIRED_TOKEN");
});

test("I. password reset without a reservation updates only the site hash, then resume uses the new password", async (t) => {
  const NEW_PASSWORD = "Fresh!Royal551";
  const { state } = memoryStore(t, { pending: null });
  const pendingUpdate = t.mock.fn(async () => ({}));
  t.mock.method(passwordService, "hashPassword", async (password: string) => `site:${password}`);
  const gameUpdate = t.mock.method(gameAccountService, "updatePasswordHash", async () => {});
  // synchronize() reads extra delegates on the transaction client.
  stubDelegate(t, prisma, "$transaction", async (callback: (client: unknown) => unknown) => callback({
    $executeRaw: async () => 0,
    user: { findUnique: async () => state.user, update: async ({ data }: { data: Record<string, unknown> }) => (state.user = { ...state.user, ...data }) },
    gameAccount: { findFirst: async () => null },
    pendingGameAccount: { findUnique: async () => null, update: pendingUpdate },
    passwordResetToken: { updateMany: async () => ({ count: 0 }) },
    session: { updateMany: async () => ({ count: 0 }) }
  }));

  await passwordSynchronizationService.synchronize({ userId: pendingUser.id, newPassword: NEW_PASSWORD, source: "SITE_RESET", requestInfo: {} });
  assert.equal(state.user.passwordHash, `site:${NEW_PASSWORD}`);
  assert.equal(pendingUpdate.mock.callCount(), 0);
  assert.equal(gameUpdate.mock.callCount(), 0, "no game account is touched");

  const resumedUser = { ...pendingUser, passwordHash: state.user.passwordHash as string };
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => resumedUser);
  t.mock.method(recaptchaService, "verify", async () => ({ outcome: "pass" as const }));
  t.mock.method(invitationsService, "resolveCode", async () => null);
  t.mock.method(passwordService, "verifyPassword", async (hash: string, password: string) => hash === `site:${password}`);
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.emailVerificationToken, "findFirst", async () => null);
  const renew = t.mock.method(passwordSynchronizationService, "renewPendingRegistration", async () => {});
  t.mock.method(authService, "requestEmailVerificationForUser", async () => ({ sent: true, retryAfterSeconds: 60 }));

  await authService.register(registerInput(PASSWORD), {});
  assert.equal(renew.mock.callCount(), 0, "the old password no longer resumes");
  await authService.register(registerInput(NEW_PASSWORD), {});
  assert.equal(renew.mock.callCount(), 1);
  assert.equal(renew.mock.calls[0]!.arguments[2], NEW_PASSWORD);
});

test("resume e-mail template links to /register in every language without secrets", () => {
  for (const lang of ["pt-BR", "en-US", "es", "fr"] as const) {
    const message = buildRegistrationResumeEmail("https://example.test/register", lang);
    assert.match(message.html, /href="https:\/\/example\.test\/register"/);
    assert.match(message.text, /https:\/\/example\.test\/register/);
  }
  assert.match(buildRegistrationResumeEmail("https://example.test/register", "pt-BR").html, /Retomar cadastro/);
});
