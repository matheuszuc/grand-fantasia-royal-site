import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import type { User } from "@prisma/client";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { buildExistingAccountEmail, emailService } from "../email/email.service.js";
import { invitationsService } from "../invitations/invitations.service.js";
import { passwordService } from "../security/password.service.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
import { recaptchaService } from "../security/recaptcha.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { usersRepository } from "../users/users.repository.js";
import { authService } from "./auth.service.js";

// Prisma model delegates are Proxies; define the stub directly and restore after.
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

const EMAIL = "owner@example.com";

const baseUser = {
  id: "10000000-0000-4000-8000-0000000000a1",
  name: "realowner",
  email: EMAIL,
  emailNormalized: EMAIL,
  passwordHash: "stored-password-hash",
  role: "USER",
  status: "active",
  emailVerifiedAt: new Date(),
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

const activeUser: User = baseUser;
const pendingUser: User = { ...baseUser, status: "pending_verification", emailVerifiedAt: null };

function mockRegistration(t: TestContext, existing: User | null, options: { recentNotice?: boolean } = {}) {
  t.mock.method(recaptchaService, "verify", async () => ({ outcome: "pass" as const }));
  t.mock.method(invitationsService, "resolveCode", async () => null);
  t.mock.method(usersRepository, "findByNormalizedEmail", async () => existing);
  // Wrong password for the pending case: not resumable, so it stays generic.
  t.mock.method(passwordService, "verifyPassword", async () => false);
  stubDelegate(t, prisma.gameAccount, "findUnique", async () => null);
  stubDelegate(t, prisma.pendingGameAccount, "findUnique", async () => null);
  const noticeLookup = stubDelegate(t, prisma.securityEvent, "findFirst", async () => (options.recentNotice ? { id: "recent" } : null));
  t.mock.method(passwordSynchronizationService, "createSynchronizedAccount", async () => ({ ...pendingUser, name: "newplayer" }));
  const verification = t.mock.method(authService, "requestEmailVerificationForUser", async () => ({ sent: true, retryAfterSeconds: 60 }));
  const notice = t.mock.method(emailService, "sendExistingAccountEmail", async () => {});
  const events = t.mock.method(securityEventsService, "record", async () => {});
  return { notice, noticeLookup, verification, events };
}

const body = (lang?: string) => ({
  name: "newplayer",
  email: EMAIL,
  password: "Royal!Test882",
  termsAccepted: true,
  ...(lang ? { lang } : {})
});

test("register: public response is identical for unknown, pending and active e-mails; only active gets the notice", async (t) => {
  const app = await buildApp();
  t.after(() => app.close());

  const responses: Array<{ status: number; body: string; cookies: unknown; elapsed: number }> = [];
  const noticeCalls: number[] = [];

  for (const [index, existing] of [null, pendingUser, activeUser].entries()) {
    await t.test(existing ? existing.status : "unknown", async (st) => {
      const { notice } = mockRegistration(st, existing);
      const started = Date.now();
      const response = await app.inject({
        method: "POST",
        url: "/auth/register",
        payload: body("fr"),
        remoteAddress: `203.0.113.${10 + index}`
      });
      responses.push({ status: response.statusCode, body: response.body, cookies: response.cookies, elapsed: Date.now() - started });
      noticeCalls.push(notice.mock.callCount());

      if (existing?.status === "active") {
        const [to, input, lang] = notice.mock.calls[0]!.arguments as unknown as [string, Record<string, string>, string];
        assert.equal(to, EMAIL);
        assert.equal(input.login, "realowner");
        assert.equal(new URL(input.loginLink!).pathname, "/login");
        assert.equal(new URL(input.forgotPasswordLink!).pathname, "/forgot-password");
        assert.equal(lang, "fr");
      }
    });
  }

  assert.equal(responses.length, 3);
  for (const response of responses) {
    assert.equal(response.status, 200);
    assert.equal(response.body, responses[0]!.body);
    assert.deepEqual(response.cookies, responses[0]!.cookies);
    assert.ok(response.elapsed >= env.AUTH_UNIFORM_RESPONSE_MS - 50, "uniform timing applies to every case");
  }
  assert.deepEqual(JSON.parse(responses[0]!.body), {
    pendingVerification: true,
    code: "PENDING_VERIFICATION",
    retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS
  });
  assert.deepEqual(noticeCalls, [0, 0, 1]);
});

test("existing account notice respects the 30 min cooldown per account", async (t) => {
  const { notice, noticeLookup, events } = mockRegistration(t, activeUser, { recentNotice: true });
  const result = await authService.register(body(), {});

  assert.deepEqual(result, { pendingVerification: true, code: "PENDING_VERIFICATION", retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS });
  assert.equal(notice.mock.callCount(), 0, "a recent notice must not be sent again");
  const where = noticeLookup.mock.calls[0]!.arguments[0]!.where;
  assert.equal(where.userId, activeUser.id);
  assert.equal(where.eventType, "REGISTER_EXISTING_ACCOUNT_NOTICE");
  const windowMs = Date.now() - (where.createdAt.gt as Date).getTime();
  assert.ok(windowMs >= 30 * 60 * 1000 - 1000 && windowMs <= 30 * 60 * 1000 + 1000);
  assert.deepEqual(events.mock.calls.at(-1)!.arguments[0]!.metadata, { noticeSent: false, throttled: true });
});

test("existing account notice is sent outside the cooldown and a delivery failure stays generic", async (t) => {
  const { notice, events } = mockRegistration(t, activeUser);
  notice.mock.mockImplementation(async () => { throw new Error("provider unavailable"); });

  const result = await authService.register(body(), {});
  assert.deepEqual(result, { pendingVerification: true, code: "PENDING_VERIFICATION", retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS });
  assert.equal(notice.mock.callCount(), 1);
  assert.equal(notice.mock.calls[0]!.arguments[2], "pt-BR");
  assert.deepEqual(events.mock.calls.at(-1)!.arguments[0]!.metadata, { noticeSent: false, throttled: false });
});

test("existing account e-mail has login and links in all 4 languages and escapes the login", () => {
  const input = { login: "a<b>", loginLink: "https://x.test/login", forgotPasswordLink: "https://x.test/forgot-password" };
  const subjects = new Set<string>();
  for (const lang of ["pt-BR", "en-US", "es", "fr"] as const) {
    const message = buildExistingAccountEmail(input, lang);
    subjects.add(message.subject);
    assert.ok(message.subject.includes("GF Royal"));
    assert.ok(message.html.includes("a&#60;b&#62;") && !message.html.includes("a<b>"));
    assert.ok(message.text.includes("a<b>"));
    for (const link of [input.loginLink, input.forgotPasswordLink]) {
      assert.ok(message.html.includes(link) && message.text.includes(link));
    }
  }
  assert.equal(subjects.size, 4);
});
