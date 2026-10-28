import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gameAccountService } from "../game-account/game-account.service.js";
import { passwordService } from "../security/password.service.js";
import { resetRateLimitsForTests } from "../security/rate-limit.js";
import { securityEventsService } from "../security/security-events.service.js";
import { adminApiKeyService } from "./admin-api-key.service.js";

const URL = "/internal/life-admin/users/reset-password";
const API_KEY = "life-admin-test-key";
const CONFIRMATION_CODE = env.ADMIN_RESET_CONFIRMATION_CODE ?? "confirm";
const NEW_PASSWORD = "royal2026";

async function createAdminAndPlayer(t: TestContext) {
  const adminId = randomUUID();
  const playerId = randomUUID();
  const gameLogin = `lat${playerId.slice(0, 8)}`;
  await prisma.user.create({ data: { id: adminId, name: `admin-${adminId}`, email: `${adminId}@example.test`,
    emailNormalized: `${adminId}@example.test`, passwordHash: "x", role: "ADMIN", status: "active" } });
  await prisma.user.create({ data: { id: playerId, name: gameLogin, email: `${playerId}@example.test`,
    emailNormalized: `${playerId}@example.test`, passwordHash: await passwordService.hashPassword("Old@2026aa"),
    status: "active", emailVerifiedAt: new Date() } });
  await prisma.gameAccount.create({ data: { userId: playerId, gameLogin, gameAccountId: "4242", status: "linked" } });
  await prisma.session.create({ data: { userId: playerId, sessionTokenHash: randomUUID(), expiresAt: new Date(Date.now() + 3_600_000) } });
  t.after(async () => {
    await prisma.adminAuditLog.deleteMany({ where: { adminId } });
    await prisma.session.deleteMany({ where: { userId: playerId } });
    await prisma.gameAccount.deleteMany({ where: { userId: playerId } });
    await prisma.user.deleteMany({ where: { id: { in: [adminId, playerId] } } });
  });
  return { adminId, playerId, gameLogin };
}

function mockAuth(t: TestContext, adminId: string, scope = "password_reset") {
  t.mock.method(adminApiKeyService, "findActiveBySecret", async (secret: string) =>
    secret === API_KEY
      ? { id: randomUUID(), userId: adminId, scopes: [scope], user: { id: adminId, role: "ADMIN", status: "active" } }
      : null);
  t.mock.method(adminApiKeyService, "touchLastUsed", async () => ({}));
}

function mockGame(t: TestContext) {
  t.mock.method(securityEventsService, "record", async () => {});
  t.mock.method(gameAccountService, "getPasswordSnapshot", async (identity: { gameLogin: string; gameAccountId: string }) => ({
    ...identity, accountPasswordHash: "old", userPasswordHash: "old", userPwdHash: null
  }));
  return t.mock.method(gameAccountService, "updatePasswordHash", async () => {});
}

async function post(body: Record<string, unknown>, headers: Record<string, string> = { "x-admin-api-key": API_KEY }) {
  const app = await buildApp();
  try {
    return await app.inject({ method: "POST", url: URL, headers: { "content-type": "application/json", ...headers }, payload: body });
  } finally {
    await app.close();
  }
}

test.beforeEach(() => resetRateLimitsForTests());

test("reset administrativo atualiza site e GF, revoga sessoes e audita sem senha nem codigo", async (t) => {
  const { adminId, playerId, gameLogin } = await createAdminAndPlayer(t);
  mockAuth(t, adminId);
  const game = mockGame(t);
  const logs: string[] = [];
  const originalWrite = process.stdout.write.bind(process.stdout);
  process.stdout.write = ((chunk: string | Uint8Array, ...rest: never[]) => {
    logs.push(String(chunk));
    return originalWrite(chunk, ...rest);
  }) as typeof process.stdout.write;
  let response;
  try {
    response = await post({ gameLogin, newPassword: NEW_PASSWORD, confirmationCode: CONFIRMATION_CODE, reason: "Solicitacao do jogador" });
  } finally {
    process.stdout.write = originalWrite;
  }

  assert.equal(response.statusCode, 200, response.body);
  assert.equal(response.json().revokedSessions, 1);
  assert.equal(game.mock.callCount(), 1);
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: playerId } });
  assert.equal(await passwordService.verifyPassword(updated.passwordHash, NEW_PASSWORD), true);
  assert.equal(await prisma.session.count({ where: { userId: playerId, revokedAt: null } }), 0);

  const audits = await prisma.adminAuditLog.findMany({ where: { adminId } });
  assert.equal(audits.length, 1);
  assert.equal(audits[0]?.action, "LIFE_ADMIN_PASSWORD_RESET");
  assert.equal(audits[0]?.targetId, playerId);
  const serialized = JSON.stringify(audits) + response.body + logs.join("");
  assert.equal(serialized.includes("Solicitacao do jogador"), true);
  assert.equal(serialized.includes(NEW_PASSWORD), false);
  assert.equal(serialized.includes(CONFIRMATION_CODE), false);
});

test("jogador inexistente retorna 404 USER_NOT_FOUND", async (t) => {
  const { adminId } = await createAdminAndPlayer(t);
  mockAuth(t, adminId);
  const game = mockGame(t);
  const response = await post({ gameLogin: "nao-existe-xyz", newPassword: NEW_PASSWORD, confirmationCode: CONFIRMATION_CODE });
  assert.equal(response.statusCode, 404);
  assert.equal(response.json().error.code, "USER_NOT_FOUND");
  assert.equal(game.mock.callCount(), 0);
});

test("senha fora da politica retorna 400 com mensagem da politica", async (t) => {
  const { adminId, gameLogin } = await createAdminAndPlayer(t);
  mockAuth(t, adminId);
  const game = mockGame(t);
  for (const newPassword of ["abc123", "abcdefghij", "abc12345#"]) {
    const response = await post({ gameLogin, newPassword, confirmationCode: CONFIRMATION_CODE });
    assert.equal(response.statusCode, 400);
    assert.equal(response.json().error.code, "PASSWORD_FORMAT_INVALID");
    assert.match(response.json().error.message, /8 e 20 caracteres/);
  }
  const mismatch = await post({ gameLogin, newPassword: NEW_PASSWORD, confirmPassword: "royal2027", confirmationCode: CONFIRMATION_CODE });
  assert.equal(mismatch.json().error.code, "PASSWORD_CONFIRMATION_MISMATCH");
  assert.equal(game.mock.callCount(), 0);
});

test("confirmationCode invalido e recusado e auditado sem o codigo", async (t) => {
  const { adminId, playerId, gameLogin } = await createAdminAndPlayer(t);
  mockAuth(t, adminId);
  const game = mockGame(t);
  const response = await post({ gameLogin, newPassword: NEW_PASSWORD, confirmationCode: "codigo-errado" });
  assert.equal(response.statusCode, 403);
  assert.equal(game.mock.callCount(), 0);
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: playerId } });
  assert.equal(await passwordService.verifyPassword(updated.passwordHash, NEW_PASSWORD), false);
  const audits = JSON.stringify(await prisma.adminAuditLog.findMany({ where: { adminId } }));
  assert.equal(audits.includes("codigo-errado"), false);
  assert.equal(audits.includes(NEW_PASSWORD), false);
});

test("sem API key ou com scope insuficiente a rota recusa", async (t) => {
  const { adminId, gameLogin } = await createAdminAndPlayer(t);
  const body = { gameLogin, newPassword: NEW_PASSWORD, confirmationCode: CONFIRMATION_CODE };
  mockAuth(t, adminId, "revenue_dashboard");
  assert.equal((await post(body, {})).statusCode, 401);
  assert.equal((await post(body, { "x-admin-api-key": "outra" })).statusCode, 401);
  assert.equal((await post(body)).statusCode, 403);
});

test("alvo ADMIN e recusado com 403 generico, sem trocar senha, com security event e auditoria", async (t) => {
  const { adminId, playerId, gameLogin } = await createAdminAndPlayer(t);
  await prisma.user.update({ where: { id: playerId }, data: { role: "ADMIN" } });
  mockAuth(t, adminId);
  const game = mockGame(t);
  const record = t.mock.method(securityEventsService, "record", async () => {});

  const response = await post({ gameLogin, newPassword: NEW_PASSWORD, confirmationCode: CONFIRMATION_CODE });

  assert.equal(response.statusCode, 403);
  assert.equal(response.json().error.code, "FORBIDDEN");
  assert.doesNotMatch(response.json().error.message, /admin/i);
  assert.equal(game.mock.callCount(), 0);
  const updated = await prisma.user.findUniqueOrThrow({ where: { id: playerId } });
  assert.equal(await passwordService.verifyPassword(updated.passwordHash, NEW_PASSWORD), false);
  assert.equal(await prisma.session.count({ where: { userId: playerId, revokedAt: null } }), 1);
  const audits = await prisma.adminAuditLog.findMany({ where: { adminId } });
  assert.equal(audits.length, 1);
  assert.equal(audits[0]?.targetId, playerId);
  assert.deepEqual(
    { success: (audits[0]?.metadata as Record<string, unknown>).success, errorCode: (audits[0]?.metadata as Record<string, unknown>).errorCode },
    { success: false, errorCode: "FORBIDDEN" }
  );
  assert.equal((audits[0]?.metadata as Record<string, unknown>).blockedReason, "TARGET_IS_ADMIN");
  const blocked = record.mock.calls
    .map((call) => call.arguments[0])
    .filter((event) => event?.eventType === "ADMIN_TARGET_RESET_BLOCKED");
  assert.equal(blocked.length, 1);
  assert.equal(blocked[0]?.userId, playerId);
  assert.equal((blocked[0]?.metadata as Record<string, unknown>).source, "LIFE_ADMIN_API_KEY");
  assert.equal((blocked[0]?.metadata as Record<string, unknown>).actorUserId, adminId);
});
