import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { spawnSync } from "node:child_process";
import test, { after, type TestContext } from "node:test";
import Fastify from "fastify";
import cookie from "@fastify/cookie";
import { prisma } from "../../database/prisma.js";
import { env } from "../../config/env.js";
import { financeService } from "../dashboard/finance.service.js";
import { RankingSeasonService } from "../ranking/ranking-season.service.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { buildApp } from "../../app.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { registerController, verifyEmailController } from "../auth/auth.controller.js";
import { usersService } from "../users/users.service.js";
import { emailService } from "../email/email.service.js";
import { gameAccountService } from "../game-account/game-account.service.js";
import { passwordService } from "./password.service.js";
import { recaptchaService } from "./recaptcha.service.js";
import { securityEventsService } from "./security-events.service.js";
import { tokenService } from "./token.service.js";
import { passwordSynchronizationService, PENDING_REGISTRATION_TTL_MS } from "./password-synchronization.service.js";
import { cleanupExpiredRegistrationReservations } from "./data-retention.service.js";
import { consumeRateLimit, resetRateLimitsForTests, getRateLimitBucketCountForTests } from "./rate-limit.js";
import { newsQuerySchema, videosQuerySchema } from "../discord-content/discord-content.schemas.js";

function stub(t: TestContext, object: any, key: string, fn: (...args: any[]) => any) {
  const original = object[key];
  const mocked = t.mock.fn(fn);
  Object.defineProperty(object, key, { value: mocked, configurable: true, writable: true });
  t.after(() => Object.defineProperty(object, key, { value: original, configurable: true, writable: true }));
  return mocked;
}
async function createUser(t: TestContext, verified = false) {
  const id = randomUUID();
  const user = await prisma.user.create({ data: { id, name: `audit${id.slice(0, 8)}`, email: `${id}@example.test`, emailNormalized: `${id}@example.test`, passwordHash: "old-hash", status: verified ? "active" : "pending_verification", emailVerifiedAt: verified ? new Date() : null } });
  t.after(async () => { await prisma.user.delete({ where: { id } }); });
  return user;
}
after(async () => { await prisma.$disconnect(); });

test("SEC-01 private and error responses prohibit caching", async () => {
  const app = await buildApp();
  app.log.level = "silent";
  try {
    for (const url of ["/auth/me", "/not-found"]) {
      const response = await app.inject({ url });
      assert.equal(response.headers["cache-control"], "private, no-store");
      assert.equal(response.headers.pragma, "no-cache");
    }
  } finally { await app.close(); }
});

test("SEC-02 request logs never contain OAuth query credentials", () => {
  const child = spawnSync(process.execPath, ["--require", "./scripts/node-test-bootstrap.cjs", "--import", "tsx", "--input-type=module", "-e", `
    import { buildApp } from './src/app.ts';
    const app = await buildApp();
    await app.inject({ url: '/health?code=SECRET_CODE_SENTINEL&state=SECRET_STATE_SENTINEL' });
    await app.inject({ url: '/missing?code=SECRET_CODE_SENTINEL&state=SECRET_STATE_SENTINEL' });
    await app.close();
  `], { encoding: "utf8", env: process.env, timeout: 15000, windowsHide: true });
  assert.equal(child.status, 0, child.stderr);
  assert.match(child.stdout, /incoming request/);
  assert.doesNotMatch(child.stdout + child.stderr, /SECRET_(CODE|STATE)_SENTINEL/);
});

test("SEC-03 low entropy identifiers use a keyed digest while random tokens keep SHA256", () => {
  const value = "203.0.113.42";
  assert.notEqual(tokenService.hashOptionalValue(value), tokenService.hashToken(value));
  assert.equal(tokenService.hashOptionalValue(value), tokenService.hashOptionalValue(value));
  assert.equal(tokenService.hashOptionalValue(undefined), null);
  assert.equal(tokenService.hashToken("abc"), "ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad");
});

test("SEC-04 expired reservations can be reclaimed and renewed without deleting the user", async t => {
  const user = await createUser(t);
  const gameLogin = user.name;
  await prisma.pendingGameAccount.create({ data: { userId: user.id, gameLogin, encryptedPasswordHash: "old", createdAt: new Date(Date.now() - PENDING_REGISTRATION_TTL_MS - 1000) } });
  assert.ok(await cleanupExpiredRegistrationReservations() >= 1);
  assert.equal(await prisma.pendingGameAccount.findUnique({ where: { userId: user.id } }), null);
  assert.ok(await prisma.user.findUnique({ where: { id: user.id } }));
  await passwordSynchronizationService.renewPendingRegistration(user, gameLogin, "Royal@2026");
  const renewed = await prisma.pendingGameAccount.findUniqueOrThrow({ where: { userId: user.id } });
  assert.equal(renewed.gameLogin, gameLogin);
  assert.ok(renewed.createdAt.getTime() > Date.now() - 5000);
  assert.notEqual(renewed.encryptedPasswordHash, "old");
  await cleanupExpiredRegistrationReservations();
  assert.ok(await prisma.pendingGameAccount.findUnique({ where: { userId: user.id } }));
});

test("SEC-05 public content rejects excessively deep pages", () => {
  for (const schema of [newsQuerySchema, videosQuerySchema]) {
    assert.equal(schema.safeParse({ page: "1000000000" }).success, false);
    assert.equal(schema.safeParse({ page: "1", idioma: "pt-BR" }).success, true);
  }
});

test("SEC-06 registration responses match for new, existing, reserved and mail-failure cases", async t => {
  const app = Fastify({ logger: false });
  await app.register(cookie);
  app.post("/register", registerController);
  let outcome: any = { id: randomUUID(), email: "new@example.test" };
  t.mock.method(authService, "register", async () => { if (outcome instanceof Error) throw outcome; return outcome; });
  const bodies = [];
  try {
    for (const value of [outcome, { pendingVerification: true, retryAfterSeconds: 42 }, new AppError(409, "GAME_LOGIN_PENDING", "reserved"), new AppError(503, "EMAIL_DELIVERY_FAILED_AFTER_CREATE", "failed")]) {
      outcome = value;
      const response = await app.inject({ method: "POST", url: "/register", payload: {} });
      assert.equal(response.statusCode, 200);
      assert.equal(response.headers["set-cookie"], undefined);
      bodies.push(response.json());
    }
    for (const body of bodies) assert.deepEqual(body, bodies[0]);
  } finally { await app.close(); }
});

test("SEC-06 Discord onboarding grant is issued only after email proof and internal ID is omitted", async t => {
  const oldSecret = env.DISCORD_CLIENT_SECRET;
  env.DISCORD_CLIENT_SECRET = "synthetic-test-secret";
  t.after(() => { env.DISCORD_CLIENT_SECRET = oldSecret; });
  const app = Fastify({ logger: false });
  await app.register(cookie);
  app.post("/verify", verifyEmailController);
  t.mock.method(authService, "verifyEmail", async () => ({ success: true, message: "verified", verifiedUserId: randomUUID() }));
  try {
    const response = await app.inject({ method: "POST", url: "/verify", payload: {} });
    assert.equal(response.json().discordRegistrationRequired, true);
    assert.equal(response.json().verifiedUserId, undefined);
    assert.ok(response.headers["set-cookie"]);
  } finally { await app.close(); }
});

test("SEC-07 saturation cannot renew a blocked identity, even with equal duration windows", () => {
  resetRateLimitsForTests();
  try {
    const target = { key: "blocked", max: 1, window: "2 hours", now: 1000 };
    assert.equal(consumeRateLimit(target), true);
    for (let i = 0; i < 11000; i++) consumeRateLimit({ ...target, key: `flood:${i}`, now: 2000 });
    assert.equal(getRateLimitBucketCountForTests(), 10000);
    assert.equal(consumeRateLimit({ ...target, now: 4000000 }), false);
    assert.equal(consumeRateLimit({ ...target, key: "new-at-capacity", now: 4000000 }), false);
    assert.equal(consumeRateLimit({ ...target, now: 7201001 }), true);
  } finally { resetRateLimitsForTests(); }
});

test("SEC-08 concurrent verification sends count consumed tokens and enforce the hourly cap", async t => {
  const user = await createUser(t);
  const oldCap = env.EMAIL_VERIFICATION_MAX_PER_HOUR;
  const oldCooldown = env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS;
  env.EMAIL_VERIFICATION_MAX_PER_HOUR = 3;
  env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS = 0;
  t.after(() => { env.EMAIL_VERIFICATION_MAX_PER_HOUR = oldCap; env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS = oldCooldown; });
  const send = t.mock.method(emailService, "sendVerificationEmail", async () => {});
  t.mock.method(securityEventsService, "record", async () => {});
  // created_at vem do relogio do Postgres (DEFAULT CURRENT_TIMESTAMP) e o cooldown
  // compara com Date.now() do Node. Com cooldown 0, alguns ms de diferenca entre os
  // dois relogios faziam um pedido ser recusado com retryAfter=1 (intermitente na
  // suite completa). O relogio do Node fica fixo 1s a frente: so o limite por hora decide.
  t.mock.timers.enable({ apis: ["Date"], now: Date.now() + 1000 });
  const results = await Promise.all(Array.from({ length: 8 }, () => authService.requestEmailVerificationForUser(user, {})));
  assert.equal(results.filter(result => result.sent).length, 3);
  assert.equal(send.mock.callCount(), 3);
  assert.equal(await prisma.emailVerificationToken.count({ where: { userId: user.id } }), 3);
  assert.equal(await prisma.emailVerificationToken.count({ where: { userId: user.id, usedAt: null } }), 1);
  assert.ok(results.filter(result => !result.sent).every(result => result.retryAfterSeconds > 3500));
});

for (const committed of [false, true]) {
  test(`SEC-09 handles rejected COMMIT with site ${committed ? "committed" : "rolled back"}`, async t => {
    let transactions = 0;
    let siteHash = "old-hash";
    let gameHash = "old-game-hash";
    const calls: string[] = [];
    t.mock.method(passwordService, "hashPassword", async () => "new-site-hash");
    t.mock.method(securityEventsService, "record", async () => {});
    t.mock.method(gameAccountService, "getPasswordSnapshot", async () => ({ gameLogin: "testplayer", gameAccountId: "1", accountPasswordHash: "old-game-hash", userPasswordHash: "old-game-hash", userPwdHash: "old-game-hash" }));
    t.mock.method(gameAccountService, "updatePasswordHash", async (_snapshot: unknown, hash: string) => { gameHash = hash; });
    const restore = t.mock.method(gameAccountService, "restorePasswordHashes", async () => { calls.push("restore"); gameHash = "old-game-hash"; });
    const tx = { user: { findUnique: async () => ({ id: "user", passwordHash: siteHash, emailVerifiedAt: new Date() }), update: async () => { siteHash = "new-site-hash"; } }, gameAccount: { findFirst: async () => ({ gameLogin: "testplayer", gameAccountId: "1" }) }, passwordResetToken: { updateMany: async () => ({ count: 0 }) }, session: { updateMany: async () => ({ count: 2 }) } };
    stub(t, prisma, "$transaction", async callback => {
      transactions++;
      if (transactions === 1) {
        try { return await callback({ $executeRaw: async () => { calls.push("lock"); }, user: tx.user }); }
        finally { calls.push("unlock"); }
      }
      await callback(tx);
      if (!committed) siteHash = "old-hash";
      throw new Error("commit acknowledgement failure");
    });
    const operation = passwordSynchronizationService.synchronize({ userId: "user", newPassword: "Royal@2026", source: "SITE_RESET", requestInfo: {} });
    if (committed) {
      assert.equal((await operation).revokedSessions, 2);
      assert.equal(restore.mock.callCount(), 0);
      assert.notEqual(gameHash, "old-game-hash");
    } else {
      await assert.rejects(operation, (error: unknown) => error instanceof AppError && error.code === "PASSWORD_SYNC_FAILED");
      assert.equal(gameHash, "old-game-hash");
      assert.deepEqual(calls, ["lock", "restore", "unlock"]);
    }
  });
}

test("SEC-10 password reset between verification and session issuance rejects stale login", async t => {
  const user = await createUser(t, true);
  t.mock.method(usersService, "findByEmail", async () => user);
  t.mock.method(recaptchaService, "verify", async () => ({ outcome: "pass" }));
  t.mock.method(securityEventsService, "record", async () => {});
  t.mock.method(passwordService, "verifyLoginPassword", async () => {
    await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      await tx.user.update({ where: { id: user.id }, data: { passwordHash: "new-hash" } });
      await tx.session.updateMany({ where: { userId: user.id }, data: { revokedAt: new Date() } });
    });
    return true;
  });
  await assert.rejects(authService.login({ email: user.email, password: "Old@2026aa" }, {}), (error: unknown) => error instanceof AppError && error.code === "INVALID_CREDENTIALS");
  assert.equal(await prisma.session.count({ where: { userId: user.id, revokedAt: null } }), 0);
});


test("SEC-04 password recovery still works after the reservation was removed", async t => {
  const user = await createUser(t);
  t.mock.method(securityEventsService, "record", async () => {});
  const game = t.mock.method(gameAccountService, "updatePasswordHash", async () => { throw new Error("No game account exists"); });
  await passwordSynchronizationService.synchronize({ userId: user.id, newPassword: "Royal@2026", source: "SITE_RESET", requestInfo: {} });
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(await passwordService.verifyPassword(updated.passwordHash, "Royal@2026"), true);
  assert.equal(game.mock.callCount(), 0);
});

test("SEC-05 finance pagination preserves total count and complete aggregates", async () => {
  const id = randomUUID();
  const user = await prisma.user.create({ data: { id, name: "finance-test", email: `${id}@example.test`, emailNormalized: `${id}@example.test`, passwordHash: "test" } });
  const approvedAt = new Date("2001-01-01T12:00:00Z");
  const input = { from: "2001-01-01", to: "2001-01-01" };
  try {
    for (const amountCents of [100, 200, 300]) {
      const order = await prisma.order.create({ data: { userId: user.id, orderNumber: randomUUID(), packageCode: "audit-pagination", packageName: "Audit package", amountCents, currency: "BRL", rewardType: "AP", rewardAmount: 100, status: "paid", metadata: { revenueSource: "ROYAL_COIN" } } });
      await prisma.payment.create({ data: { orderId: order.id, userId: user.id, status: "approved", provider: "woovi", amountCents, currency: "BRL", approvedAt, createdAt: new Date(approvedAt.getTime() + amountCents) } });
    }
    const foreignOrder = await prisma.order.create({ data: { userId: user.id, orderNumber: randomUUID(), packageCode: "foreign", packageName: "Foreign", amountCents: 500, currency: "USD", rewardType: "AP", rewardAmount: 100, status: "paid", metadata: { revenueSource: "OTHER" } } });
    await prisma.payment.create({ data: { orderId: foreignOrder.id, userId: user.id, status: "approved", provider: "woovi", amountCents: 500, currency: "USD", approvedAt } });
    const integrity = await financeService.getIntegrity(input);
    assert.equal(integrity.issues.unclassifiedApprovedPayments, 0, "Integrity preserves the BRL scope");
    const summary = await financeService.getSummary(input);
    const first = await financeService.getTransactions({ ...input, pageSize: 1 });
    const second = await financeService.getTransactions({ ...input, page: 2, pageSize: 1 });
    const beyond = await financeService.getTransactions({ ...input, page: 4, pageSize: 1 });
    const packages = await financeService.getRoyalCoinPackages(input);
    assert.equal(summary.totalRevenue, 600);
    assert.equal(summary.approvedTransactions, 3);
    assert.equal(first.items.length, 1);
    assert.equal(first.pagination.total, 3);
    assert.equal(first.items[0]?.amount, 300);
    assert.equal(second.items[0]?.amount, 200);
    assert.equal(beyond.items.length, 0);
    assert.equal(beyond.pagination.total, 3);
    assert.equal(packages.items[0]?.revenue, 600);
    assert.equal(packages.items[0]?.unitAmount, 300);
    assert.equal(packages.items[0]?.sales, 3);
  } finally {
    await prisma.payment.deleteMany({ where: { userId: user.id } });
    await prisma.order.deleteMany({ where: { userId: user.id } });
    await prisma.user.delete({ where: { id: user.id } });
  }
});

test("SEC-05 ranking coalesces requests and bounds concurrent database reads", async t => {
  const previous = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  t.after(() => { env.GAME_DELIVERY_ENABLED = previous; });
  const service = new RankingSeasonService();
  let release!: () => void;
  const gate = new Promise<void>(resolve => { release = resolve; });
  t.mock.method(gfDatabaseService, "isConfigured", () => true);
  const reads = t.mock.method(gfDatabaseService, "getActiveRankingCharacters", async () => {
    await gate;
    return [{ character_id: 42, player_name: "Audit", player_class: 1, win_count: 1, lose_count: 0, mvp_count: 0, join_count: 1 }];
  });
  const baselineReads = stub(t, prisma.rankingSeasonBaseline, "findMany", async () => []);
  const same = [service.getRanking("same"), service.getRanking("same")];
  const others = [service.getRanking("a"), service.getRanking("b"), service.getRanking("c")];
  try {
    await assert.rejects(service.getRanking("over-capacity"), (error: unknown) => error instanceof AppError && error.code === "RATE_LIMITED");
  } finally { release(); }
  const results = await Promise.all([...same, ...others]);
  assert.deepEqual(results[0], results[1]);
  assert.equal(reads.mock.callCount(), 4);
  assert.deepEqual(baselineReads.mock.calls[0]!.arguments[0], { where: { characterId: { in: [42] } }, take: 5000 });
  await service.getRanking("same");
  assert.equal(reads.mock.callCount(), 4);
});


test("SEC-04 another registration can claim an expired name and the former owner cannot steal it back", async t => {
  const previous = env.GAME_ACCOUNT_CREATION_ENABLED;
  env.GAME_ACCOUNT_CREATION_ENABLED = true;
  t.after(() => { env.GAME_ACCOUNT_CREATION_ENABLED = previous; });
  const oldUser = await createUser(t);
  await prisma.pendingGameAccount.create({ data: { userId: oldUser.id, gameLogin: oldUser.name, encryptedPasswordHash: "expired", createdAt: new Date(Date.now() - PENDING_REGISTRATION_TTL_MS - 1000) } });
  t.mock.method(securityEventsService, "record", async () => {});
  const gameCreate = t.mock.method(gameAccountService, "createAccount", async () => { throw Error("Must not activate an expired reservation"); });
  const newUser = await passwordSynchronizationService.createSynchronizedAccount({ gameLogin: oldUser.name, email: `${randomUUID()}@example.test`, password: "Royal@2026", termsAcceptedAt: new Date(), requestInfo: {} });
  t.after(async () => { await prisma.user.delete({ where: { id: newUser.id } }); });
  assert.equal((await prisma.pendingGameAccount.findUniqueOrThrow({ where: { gameLogin: oldUser.name } })).userId, newUser.id);
  await assert.rejects(passwordSynchronizationService.renewPendingRegistration(oldUser, oldUser.name, "Royal@2026"), (error: unknown) => error instanceof AppError && error.code === "GAME_LOGIN_PENDING");
  const token = await prisma.emailVerificationToken.create({ data: { userId: oldUser.id, sentToEmail: oldUser.email, tokenHash: randomUUID(), expiresAt: new Date(Date.now() + 60000) } });
  await assert.rejects(passwordSynchronizationService.activatePendingGameAccount({ userId: oldUser.id, verificationTokenId: token.id, requestInfo: {} }), (error: unknown) => error instanceof AppError && error.code === "INVALID_OR_EXPIRED_TOKEN");
  assert.equal(gameCreate.mock.callCount(), 0);
});
