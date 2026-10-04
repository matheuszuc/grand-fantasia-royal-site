import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { mock } from "node:test";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { tokenService } from "../security/token.service.js";
import { authService, classifyPasswordResetFailure } from "./auth.service.js";

const now = new Date("2026-09-30T12:00:00Z");
const future = new Date("2026-09-30T13:00:00Z");

test("classifica falhas de redefinicao pelo motivo real", () => {
  assert.equal(classifyPasswordResetFailure(null, now, false), "INVALID");
  assert.equal(classifyPasswordResetFailure({ usedAt: null, expiresAt: future, userBlocked: true }, now, false), "BLOCKED_USER");
  assert.equal(classifyPasswordResetFailure({ usedAt: now, expiresAt: future, userBlocked: false }, now, false), "ALREADY_USED");
  assert.equal(classifyPasswordResetFailure({ usedAt: now, expiresAt: future, userBlocked: false }, now, true), "SUPERSEDED");
  assert.equal(classifyPasswordResetFailure({ usedAt: null, expiresAt: now, userBlocked: false }, now, false), "EXPIRED");
  assert.equal(classifyPasswordResetFailure({ usedAt: null, expiresAt: future, userBlocked: false }, now, false), null);
});

async function withResetUser(run: (ctx: { userId: string; issue: (expiresAt?: Date) => Promise<string> }) => Promise<void>) {
  const email = `reset-${randomUUID()}@example.org`;
  const user = await prisma.user.create({
    data: { name: "resetplayer", email, emailNormalized: email, passwordHash: "argon-old", status: "active" }
  });
  const issue = async (expiresAt = new Date(Date.now() + 30 * 60_000)) => {
    const token = tokenService.generateSecureToken();
    await prisma.passwordResetToken.create({ data: { userId: user.id, tokenHash: tokenService.hashToken(token), expiresAt } });
    return token;
  };
  const events: Array<Record<string, unknown>> = [];
  mock.method(securityEventsService, "record", async (input: Record<string, unknown>) => {
    events.push(input);
  });
  let syncCalls = 0;
  mock.method(passwordSynchronizationService, "synchronize", async (input: {
    siteMutation: (tx: unknown, ctx: { passwordHash: string; now: Date }) => Promise<unknown>;
  }) => {
    syncCalls += 1;
    return prisma.$transaction((tx) => input.siteMutation(tx, { passwordHash: `argon-${syncCalls}`, now: new Date() }));
  });
  try {
    await run({ userId: user.id, issue });
  } finally {
    mock.restoreAll();
    await prisma.user.delete({ where: { id: user.id } });
  }
  (withResetUser as unknown as { last: unknown }).last = { events, syncCalls };
}
const lastRun = () => (withResetUser as unknown as { last: { events: Array<Record<string, unknown>>; syncCalls: number } }).last;

const password = "NovaSenha123";
const requestInfo = { ip: "203.0.113.9", userAgent: "test" };

async function expectCode(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error: unknown) => error instanceof AppError && error.code === code);
}

test("reenvio com link ja utilizado retorna ALREADY_USED e nao troca a senha de novo", async () => {
  await withResetUser(async ({ issue }) => {
    const token = await issue();
    const first = await authService.resetPassword({ token, password }, requestInfo);
    assert.equal(first.success, true);
    await expectCode(authService.resetPassword({ token, password }, requestInfo), "PASSWORD_RESET_TOKEN_ALREADY_USED");
  });
  const { events, syncCalls } = lastRun();
  assert.equal(syncCalls, 1);
  const failure = events.find((event) => event.eventType === "PASSWORD_RESET_FAILED");
  assert.deepEqual(failure?.metadata, { code: "PASSWORD_RESET_TOKEN_ALREADY_USED", reasonCode: "ALREADY_USED" });
});

test("mensagem de link ja utilizado orienta login ou novo link", async () => {
  await withResetUser(async ({ issue }) => {
    const token = await issue();
    await authService.resetPassword({ token, password }, requestInfo);
    await assert.rejects(authService.resetPassword({ token, password }, requestInfo), (error: Error) =>
      /já foi utilizado.*faça login ou solicite um novo link/.test(error.message)
    );
  });
});

test("envios simultaneos: so um redefine, o outro recebe ALREADY_USED", async () => {
  await withResetUser(async ({ issue }) => {
    const token = await issue();
    const results = await Promise.allSettled([
      authService.resetPassword({ token, password }, requestInfo),
      authService.resetPassword({ token, password }, requestInfo)
    ]);
    assert.equal(results.filter((result) => result.status === "fulfilled").length, 1);
    const rejected = results.find((result) => result.status === "rejected") as PromiseRejectedResult;
    assert.equal((rejected.reason as AppError).code, "PASSWORD_RESET_TOKEN_ALREADY_USED");
  });
});

test("token inexistente mantem INVALID_OR_EXPIRED_TOKEN e grava motivo INVALID", async () => {
  await withResetUser(async () => {
    await expectCode(authService.resetPassword({ token: "x".repeat(43), password }, requestInfo), "INVALID_OR_EXPIRED_TOKEN");
  });
  const failure = lastRun().events.find((event) => event.eventType === "PASSWORD_RESET_FAILED");
  assert.deepEqual(failure?.metadata, { code: "INVALID_OR_EXPIRED_TOKEN", reasonCode: "INVALID" });
  assert.equal(failure?.userId, null);
});

test("token expirado retorna codigo proprio e motivo EXPIRED", async () => {
  await withResetUser(async ({ issue }) => {
    const token = await issue(new Date(Date.now() - 1_000));
    await expectCode(authService.resetPassword({ token, password }, requestInfo), "PASSWORD_RESET_TOKEN_EXPIRED");
  });
  const failure = lastRun().events.find((event) => event.eventType === "PASSWORD_RESET_FAILED");
  assert.deepEqual(failure?.metadata, { code: "PASSWORD_RESET_TOKEN_EXPIRED", reasonCode: "EXPIRED" });
  assert.equal(lastRun().syncCalls, 0);
});

test("link substituido por nova solicitacao continua generico (nao diz que a senha mudou)", async () => {
  await withResetUser(async ({ userId, issue }) => {
    const oldToken = await issue();
    const usedAt = new Date();
    await prisma.passwordResetToken.updateMany({ where: { userId }, data: { usedAt } });
    await prisma.passwordResetToken.create({
      data: { userId, tokenHash: tokenService.hashToken(tokenService.generateSecureToken()), expiresAt: future, createdAt: usedAt }
    });
    await expectCode(authService.resetPassword({ token: oldToken, password }, requestInfo), "INVALID_OR_EXPIRED_TOKEN");
  });
  const failure = lastRun().events.find((event) => event.eventType === "PASSWORD_RESET_FAILED");
  assert.equal((failure?.metadata as { reasonCode: string }).reasonCode, "SUPERSEDED");
});

test("senha fora da politica grava motivo POLICY sem token nem senha no evento", async () => {
  const token = "y".repeat(43);
  await withResetUser(async () => {
    await assert.rejects(authService.resetPassword({ token, password: "abc" }, requestInfo));
  });
  const failure = lastRun().events.find((event) => event.eventType === "PASSWORD_RESET_FAILED");
  assert.deepEqual(failure?.metadata, { code: "PASSWORD_FORMAT_INVALID", reasonCode: "POLICY" });
  const serialized = JSON.stringify(lastRun().events);
  assert.equal(serialized.includes(token), false);
  assert.equal(serialized.includes(tokenService.hashToken(token)), false);
  assert.equal(serialized.includes("abc\""), false);
});
