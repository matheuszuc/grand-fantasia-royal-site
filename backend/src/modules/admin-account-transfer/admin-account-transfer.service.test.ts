import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { emailService } from "../email/email.service.js";
import { createGamePasswordHash, gameAccountService, type GamePasswordSnapshot } from "../game-account/game-account.service.js";
import { passwordService } from "../security/password.service.js";
import { tokenService } from "../security/token.service.js";
import { adminAccountTransferService } from "./admin-account-transfer.service.js";

const OLD_PASSWORD = "SenhaAntiga123";
const requestInfo = { ip: "203.0.113.20", userAgent: "account-transfer-test" };
const createdUserIds: string[] = [];

// Banco do jogo em memoria: hash MD5 atual por gameAccountId.
function mockGame(t: test.TestContext) {
  const hashes = new Map<string, string>();
  t.mock.method(gameAccountService, "getPasswordSnapshot", async (identity: { gameLogin: string; gameAccountId: string }) => {
    const hash = hashes.get(identity.gameAccountId) ?? null;
    return { ...identity, accountPasswordHash: hash, userPasswordHash: hash, userPwdHash: hash } satisfies GamePasswordSnapshot;
  });
  t.mock.method(gameAccountService, "updatePasswordHash", async (snapshot: GamePasswordSnapshot, newHash: string) => {
    hashes.set(snapshot.gameAccountId, newHash);
  });
  t.mock.method(gameAccountService, "restorePasswordHashes", async (snapshot: GamePasswordSnapshot) => {
    hashes.set(snapshot.gameAccountId, snapshot.accountPasswordHash!);
  });
  return hashes;
}

function captureEmails(t: test.TestContext) {
  const sent = { resets: [] as Array<{ email: string; link: string }>, notices: [] as Array<{ email: string; discordDisconnected: boolean }> };
  t.mock.method(emailService, "sendPasswordResetEmail", async (email: string, link: string) => {
    sent.resets.push({ email, link });
  });
  t.mock.method(emailService, "sendEmailChangedNotice", async (input: { email: string; discordDisconnected: boolean }) => {
    sent.notices.push(input);
  });
  return sent;
}

async function createPlayer(label: string, game: Map<string, string>, extra: Record<string, unknown> = {}) {
  const email = `${label}-${randomUUID()}@example.com`;
  const gameLogin = `${label}${Math.floor(Math.random() * 1e9)}`.slice(0, 20);
  const gameAccountId = String(Math.floor(Math.random() * 1e9));
  const user = await prisma.user.create({
    data: {
      name: gameLogin,
      email,
      emailNormalized: email,
      passwordHash: await passwordService.hashPassword(OLD_PASSWORD),
      status: "active",
      emailVerifiedAt: new Date(),
      ...extra
    }
  });
  createdUserIds.push(user.id);
  await prisma.gameAccount.create({ data: { userId: user.id, gameLogin, gameAccountId, status: "linked", linkedAt: new Date() } });
  game.set(gameAccountId, createGamePasswordHash(OLD_PASSWORD));
  return { user, gameLogin, gameAccountId };
}

async function createAdmin() {
  const email = `admin-${randomUUID()}@example.com`;
  const admin = await prisma.user.create({
    data: { name: `adm${Date.now()}`.slice(0, 20), email, emailNormalized: email, passwordHash: "x", role: "ADMIN", status: "active" }
  });
  createdUserIds.push(admin.id);
  return admin;
}

async function createSession(userId: string) {
  return prisma.session.create({
    data: { userId, sessionTokenHash: tokenService.hashToken(randomUUID()), expiresAt: new Date(Date.now() + 3_600_000) }
  });
}

function body(userId: string, newEmail: string, confirmation = newEmail) {
  return { userId, newEmail, newEmailConfirmation: confirmation, ticket: "#4521 https://suporte/4521", note: "Venda confirmada", confirmed: true };
}

async function expectAppError(promise: Promise<unknown>, code: string) {
  await assert.rejects(promise, (error) => error instanceof AppError && error.code === code);
}

async function assertUntouched(userId: string, original: { email: string; passwordHash: string }, game: Map<string, string>, gameAccountId: string) {
  const user = await prisma.user.findUniqueOrThrow({ where: { id: userId } });
  assert.equal(user.email, original.email);
  assert.equal(user.passwordHash, original.passwordHash);
  assert.equal(game.get(gameAccountId), createGamePasswordHash(OLD_PASSWORD));
  assert.equal(await prisma.accountOwnershipTransfer.count({ where: { userId } }), 0);
}

test("e-mail ja usado por outra conta falha sem alterar nada", async (t) => {
  const game = mockGame(t);
  const sent = captureEmails(t);
  const admin = await createAdmin();
  const { user, gameAccountId } = await createPlayer("used", game);
  const { user: other } = await createPlayer("other", game);

  await expectAppError(adminAccountTransferService.transfer(body(user.id, other.email.toUpperCase()), admin.id, requestInfo), "EMAIL_ALREADY_EXISTS");

  await assertUntouched(user.id, user, game, gameAccountId);
  assert.equal(sent.resets.length + sent.notices.length, 0);
});

async function lastTransferFailureReason(userId: string) {
  const event = await prisma.securityEvent.findFirst({
    where: { userId, eventType: "ADMIN_EMAIL_CHANGE_FAILED" },
    orderBy: { createdAt: "desc" }
  });
  return (event?.metadata as Record<string, unknown> | null)?.reason;
}

test("alvo ADMIN nao pode ser transferido: erro generico, nada muda e TARGET_IS_ADMIN fica no security event", async (t) => {
  const game = mockGame(t);
  const sent = captureEmails(t);
  const admin = await createAdmin();
  const { user, gameAccountId } = await createPlayer("tadmin", game, { role: "ADMIN" });

  await assert.rejects(
    adminAccountTransferService.transfer(body(user.id, `novo-${randomUUID()}@example.com`), admin.id, requestInfo),
    (error) => error instanceof AppError
      && error.statusCode === 403
      && error.code === "FORBIDDEN"
      && !/admin/i.test(error.message)
  );

  await assertUntouched(user.id, user, game, gameAccountId);
  assert.equal(sent.resets.length + sent.notices.length, 0);
  assert.equal(await lastTransferFailureReason(user.id), "TARGET_IS_ADMIN");
});

test("emissor de API key (ADMIN_API_KEY_ISSUER_USER_IDS) tambem e protegido", async (t) => {
  const game = mockGame(t);
  captureEmails(t);
  const admin = await createAdmin();
  const { user, gameAccountId } = await createPlayer("tissuer", game);
  env.ADMIN_API_KEY_ISSUER_USER_IDS.push(user.id);
  t.after(() => {
    env.ADMIN_API_KEY_ISSUER_USER_IDS.splice(env.ADMIN_API_KEY_ISSUER_USER_IDS.indexOf(user.id), 1);
  });

  await expectAppError(
    adminAccountTransferService.transfer(body(user.id, `novo-${randomUUID()}@example.com`), admin.id, requestInfo),
    "FORBIDDEN"
  );
  await assertUntouched(user.id, user, game, gameAccountId);
  assert.equal(await lastTransferFailureReason(user.id), "TARGET_IS_ADMIN");
});

test("e-mails digitados diferentes bloqueiam a troca", async (t) => {
  const game = mockGame(t);
  captureEmails(t);
  const admin = await createAdmin();
  const { user, gameAccountId } = await createPlayer("mismatch", game);

  await expectAppError(
    adminAccountTransferService.transfer(body(user.id, `novo-${randomUUID()}@example.com`, `n0vo-${randomUUID()}@example.com`), admin.id, requestInfo),
    "EMAIL_CONFIRMATION_MISMATCH"
  );
  await assertUntouched(user.id, user, game, gameAccountId);
});

test("e-mail igual ao atual e dominio descartavel retornam erro explicito", async (t) => {
  const game = mockGame(t);
  captureEmails(t);
  const admin = await createAdmin();
  const { user } = await createPlayer("same", game);

  await expectAppError(adminAccountTransferService.transfer(body(user.id, user.email), admin.id, requestInfo), "EMAIL_CHANGE_SAME_EMAIL");
  await expectAppError(adminAccountTransferService.transfer(body(user.id, "x@mailinator.com"), admin.id, requestInfo), "INVALID_EMAIL");
});

test("troca completa e redefinicao pelo novo dono invalidam a senha antiga no site e no jogo", async (t) => {
  const game = mockGame(t);
  const sent = captureEmails(t);
  const admin = await createAdmin();
  const { user, gameLogin, gameAccountId } = await createPlayer("full", game, {
    discordUserId: `d${Date.now()}${Math.floor(Math.random() * 1000)}`,
    discordUsername: "vendedor",
    discordGlobalName: "Vendedor",
    discordAvatar: "abc",
    discordLinkedAt: new Date()
  });
  const sessions = [await createSession(user.id), await createSession(user.id)];
  const newEmail = `Comprador-${randomUUID()}@Example.com`.toLowerCase();

  const result = await adminAccountTransferService.transfer(body(user.id, newEmail), admin.id, requestInfo);
  assert.equal(result.email, newEmail);
  assert.equal(result.discordUnlinked, true);
  assert.equal(result.resetLinkSent, true);
  assert.equal(result.oldEmailNotified, true);

  const updated = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(updated.email, newEmail);
  assert.equal(updated.emailNormalized, newEmail);
  assert.equal(updated.discordUserId, null);
  assert.equal(updated.discordUsername, null);
  assert.equal(updated.discordGlobalName, null);
  assert.equal(updated.discordAvatar, null);
  assert.equal(updated.discordLinkedAt, null);

  // Todas as sessoes caem.
  for (const session of sessions) {
    const stored = await prisma.session.findUniqueOrThrow({ where: { id: session.id } });
    assert.ok(stored.revokedAt);
    assert.equal(stored.revokedReason, "account_transferred");
  }

  // Senha antiga ja nao vale logo apos a troca (site e jogo).
  assert.equal(await passwordService.verifyPassword(updated.passwordHash, OLD_PASSWORD), false);
  assert.notEqual(game.get(gameAccountId), createGamePasswordHash(OLD_PASSWORD));

  const transfers = await prisma.accountOwnershipTransfer.findMany({ where: { userId: user.id } });
  assert.equal(transfers.length, 1);
  assert.equal(transfers[0]!.oldEmail, user.email);
  assert.equal(transfers[0]!.newEmail, newEmail);
  assert.equal(transfers[0]!.adminId, admin.id);
  assert.equal(transfers[0]!.ticket, "#4521 https://suporte/4521");
  assert.equal(transfers[0]!.note, "Venda confirmada");

  const events = await prisma.securityEvent.findMany({ where: { userId: user.id } });
  const changed = events.find((event) => event.eventType === "ADMIN_EMAIL_CHANGED");
  assert.equal((changed?.metadata as Record<string, unknown>)?.adminId, admin.id);
  assert.ok(events.some((event) => event.eventType === "DISCORD_UNLINKED_BY_EMAIL_CHANGE"));

  assert.equal(sent.resets.length, 1);
  assert.equal(sent.resets[0]!.email, newEmail);
  assert.deepEqual(sent.notices, [{ email: user.email, discordDisconnected: true }]);

  // A busca admin mostra a conta como transferida, com aviso de troca recente.
  const lookup = await adminAccountTransferService.findAccount(gameLogin);
  assert.equal(lookup.transferred, true);
  assert.equal(lookup.recentTransferWarning, true);
  assert.equal(lookup.discord, null);
  assert.equal(lookup.transfers[0]!.admin?.id, admin.id);

  // Novo dono redefine pelo link recebido.
  const token = new URL(sent.resets[0]!.link).searchParams.get("token")!;
  const NEW_PASSWORD = "NovoDono2026!";
  await authService.resetPassword({ token, password: NEW_PASSWORD }, requestInfo);

  const afterReset = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(await passwordService.verifyPassword(afterReset.passwordHash, OLD_PASSWORD), false);
  assert.equal(await passwordService.verifyPassword(afterReset.passwordHash, NEW_PASSWORD), true);
  assert.notEqual(game.get(gameAccountId), createGamePasswordHash(OLD_PASSWORD));
  assert.equal(game.get(gameAccountId), createGamePasswordHash(NEW_PASSWORD));
});

// Simula a corrida: outra conta pega o e-mail depois que o jogo ja foi alterado, entao
// a transacao do site falha e o jogo precisa ser restaurado.
function stealEmailDuringGameWrite(t: test.TestContext, game: Map<string, string>, email: string, restoreFails: boolean) {
  t.mock.method(gameAccountService, "updatePasswordHash", async (snapshot: GamePasswordSnapshot, newHash: string) => {
    game.set(snapshot.gameAccountId, newHash);
    const thief = await prisma.user.create({
      data: { name: `th${Date.now()}`.slice(0, 20), email, emailNormalized: email, passwordHash: "x", status: "active" }
    });
    createdUserIds.push(thief.id);
  });
  t.mock.method(gameAccountService, "restorePasswordHashes", async (snapshot: GamePasswordSnapshot) => {
    if (restoreFails) throw new Error("gf database offline");
    game.set(snapshot.gameAccountId, snapshot.accountPasswordHash!);
  });
}

test("falha no site depois do jogo alterado: restaura a senha do jogo e nada muda", async (t) => {
  const game = mockGame(t);
  const sent = captureEmails(t);
  const admin = await createAdmin();
  const { user, gameAccountId } = await createPlayer("rollok", game);
  const newEmail = `race-${randomUUID()}@example.com`;
  stealEmailDuringGameWrite(t, game, newEmail, false);

  await expectAppError(adminAccountTransferService.transfer(body(user.id, newEmail), admin.id, requestInfo), "EMAIL_ALREADY_EXISTS");
  await assertUntouched(user.id, user, game, gameAccountId);
  assert.equal(sent.resets.length + sent.notices.length, 0);
});

test("restauracao do jogo falhou: evento critico e erro de acao manual", async (t) => {
  const game = mockGame(t);
  const sent = captureEmails(t);
  const admin = await createAdmin();
  const { user, gameLogin } = await createPlayer("rollfail", game);
  const newEmail = `race-${randomUUID()}@example.com`;
  stealEmailDuringGameWrite(t, game, newEmail, true);
  t.mock.method(console, "error", () => {});

  await assert.rejects(
    adminAccountTransferService.transfer(body(user.id, newEmail), admin.id, requestInfo),
    (error) => error instanceof AppError && error.code === "PASSWORD_ROLLBACK_FAILED" && /ação manual/.test(error.message)
  );

  const unchanged = await prisma.user.findUniqueOrThrow({ where: { id: user.id } });
  assert.equal(unchanged.email, user.email);
  assert.equal(await prisma.accountOwnershipTransfer.count({ where: { userId: user.id } }), 0);
  assert.equal(sent.resets.length + sent.notices.length, 0);

  const critical = await prisma.securityEvent.findFirst({ where: { userId: user.id, eventType: "ADMIN_EMAIL_CHANGE_ROLLBACK_FAILED" } });
  const metadata = critical?.metadata as Record<string, unknown> | undefined;
  assert.equal(metadata?.severity, "critical");
  assert.equal(metadata?.adminId, admin.id);
  assert.equal(metadata?.gameLogin, gameLogin);
});

test("reenviar link: so para conta transferida, invalida o anterior e registra", async (t) => {
  const game = mockGame(t);
  const sent = captureEmails(t);
  const admin = await createAdmin();
  const { user } = await createPlayer("resend", game);

  await expectAppError(adminAccountTransferService.resendPasswordResetLink({ userId: user.id }, admin.id, requestInfo), "CONFLICT");

  const newEmail = `resend-${randomUUID()}@example.com`;
  await adminAccountTransferService.transfer(body(user.id, newEmail), admin.id, requestInfo);
  const firstToken = new URL(sent.resets[0]!.link).searchParams.get("token")!;

  const result = await adminAccountTransferService.resendPasswordResetLink({ userId: user.id }, admin.id, requestInfo);
  assert.equal(result.email, newEmail);
  assert.equal(sent.resets.length, 2);
  assert.equal(sent.resets[1]!.email, newEmail);

  await expectAppError(authService.resetPassword({ token: firstToken, password: "NovoDono2026!" }, requestInfo), "INVALID_OR_EXPIRED_TOKEN");
  const secondToken = new URL(sent.resets[1]!.link).searchParams.get("token")!;
  await authService.resetPassword({ token: secondToken, password: "NovoDono2026!" }, requestInfo);

  const resent = await prisma.securityEvent.findFirst({ where: { userId: user.id, eventType: "ADMIN_PASSWORD_RESET_LINK_RESENT" } });
  assert.equal((resent?.metadata as Record<string, unknown>)?.adminId, admin.id);
});

test("link pendente do dono antigo vira 'substituido' (generico), nao 'ja utilizado'", async (t) => {
  const game = mockGame(t);
  const sent = captureEmails(t);
  const admin = await createAdmin();
  const { user } = await createPlayer("oldlink", game);
  await authService.sendPasswordResetLink({ id: user.id, email: user.email }, requestInfo);
  const oldOwnerToken = new URL(sent.resets[0]!.link).searchParams.get("token")!;

  await adminAccountTransferService.transfer(body(user.id, `oldlink-${randomUUID()}@example.com`), admin.id, requestInfo);

  await expectAppError(authService.resetPassword({ token: oldOwnerToken, password: "Vendedor2026" }, requestInfo), "INVALID_OR_EXPIRED_TOKEN");
  const failure = await prisma.securityEvent.findFirst({
    where: { userId: user.id, eventType: "PASSWORD_RESET_FAILED" },
    orderBy: { createdAt: "desc" }
  });
  assert.equal((failure?.metadata as Record<string, unknown>)?.reasonCode, "SUPERSEDED");
});

test.after(async () => {
  await prisma.securityEvent.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.adminAuditLog.deleteMany({ where: { adminId: { in: createdUserIds } } });
  await prisma.gameAccount.deleteMany({ where: { userId: { in: createdUserIds } } });
  await prisma.user.deleteMany({ where: { id: { in: createdUserIds } } });
  await prisma.$disconnect();
});
