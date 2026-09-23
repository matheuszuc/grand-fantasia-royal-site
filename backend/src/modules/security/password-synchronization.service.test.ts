import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { createGamePasswordHash, gameAccountService } from "../game-account/game-account.service.js";
import { changePasswordSchema, registerSchema, resetPasswordSchema } from "../auth/auth.schemas.js";
import { securityEventsService } from "./security-events.service.js";
import {
  passwordSynchronizationService,
  runCompensatedUpdate
} from "./password-synchronization.service.js";

test("MD5 do jogo usa hexadecimal de 32 caracteres", () => {
  assert.equal(createGamePasswordHash("password"), "5f4dcc3b5aa765d61d8327deb882cf99");
  assert.match(createGamePasswordHash("Royal@2026"), /^[a-f0-9]{32}$/);
});

test("senha do jogo nunca expõe texto puro no valor persistido", () => {
  const password = "Royal@2026";
  const passwordHash = createGamePasswordHash(password);

  assert.equal(passwordHash, "d2c0d6c89f1069e464083d328503b024");
  assert.notEqual(passwordHash, password);
});

test("schemas oficiais compartilham a mesma politica de senha", () => {
  const valid = "Royal@2026";
  const invalid = ["royal2026", "ROYAL2026", "Royal2026", "Royal#2026"];
  const registration = { name: "player1", email: "player@example.org", termsAccepted: true as const };

  assert.equal(registerSchema.safeParse({ ...registration, password: valid }).success, true);
  assert.equal(resetPasswordSchema.safeParse({ token: "x".repeat(32), password: valid }).success, true);
  assert.equal(changePasswordSchema.safeParse({ currentPassword: "Old@2026aa", newPassword: valid, confirmPassword: valid }).success, true);

  for (const password of invalid) {
    assert.equal(registerSchema.safeParse({ ...registration, password }).success, false);
  }

  const maxLength = "Royal@2026abcdefghij";
  assert.equal(maxLength.length, 20);
  assert.equal(registerSchema.safeParse({ ...registration, password: maxLength }).success, true);
  assert.equal(registerSchema.safeParse({ ...registration, password: `${maxLength}k` }).success, false);
});

test("cadastro exige aceite explicito dos termos e da politica", () => {
  const registration = { name: "player1", email: "player@example.org", password: "Royal@2026" };

  assert.equal(registerSchema.safeParse(registration).success, false);
  assert.equal(registerSchema.safeParse({ ...registration, termsAccepted: false }).success, false);
  assert.equal(registerSchema.safeParse({ ...registration, termsAccepted: true }).success, true);
});

test("nao compensa quando jogo e site sao atualizados", async () => {
  const calls: string[] = [];
  const result = await runCompensatedUpdate({
    updateGame: async () => { calls.push("game"); },
    updateSite: async () => { calls.push("site"); return "ok"; },
    compensateGame: async () => { calls.push("compensate"); }
  });

  assert.equal(result, "ok");
  assert.deepEqual(calls, ["game", "site"]);
});

test("restaura o jogo quando a atualizacao do site falha", async () => {
  const calls: string[] = [];
  const siteError = new Error("site failed");

  await assert.rejects(
    runCompensatedUpdate({
      updateGame: async () => { calls.push("game"); },
      updateSite: async () => { calls.push("site"); throw siteError; },
      compensateGame: async () => { calls.push("compensate"); }
    }),
    siteError
  );
  assert.deepEqual(calls, ["game", "site", "compensate"]);
});

test("falha fechada quando a compensacao tambem falha", async () => {
  await assert.rejects(
    runCompensatedUpdate({
      updateGame: async () => undefined,
      updateSite: async () => { throw new Error("site failed"); },
      compensateGame: async () => { throw new Error("compensation failed"); }
    }),
    (error: unknown) => error instanceof AppError && error.code === "PASSWORD_SYNC_FAILED"
  );
});

test("cadastro nao cria conta GF antes do e-mail e a ativacao cria somente depois", async () => {
  const user = {
    id: "00000000-0000-0000-0000-000000000101",
    name: "player1",
    email: "player@example.org",
    emailNormalized: "player@example.org",
    passwordHash: "argon",
    role: "USER",
    status: "pending_verification",
    emailVerifiedAt: null
  };
  let encryptedPasswordHash = "";
  let createdUserData: Record<string, unknown> | undefined;
  let phase: "register" | "verify" = "register";
  const originalTransaction = prisma.$transaction;
  let transactionCalls = 0;
  prisma.$transaction = (async (callback: (tx: unknown) => unknown) => {
    transactionCalls += 1;
    if (phase === "register") {
      return callback({
        $executeRaw: async () => 0,
        user: {
          create: async (args: { data: Record<string, unknown> }) => {
            createdUserData = args.data;
            return user;
          }
        },
        pendingGameAccount: {
          deleteMany: async () => ({ count: 0 }),
          create: async (args: { data: { encryptedPasswordHash: string } }) => {
            encryptedPasswordHash = args.data.encryptedPasswordHash;
            return args.data;
          }
        }
      });
    }
    return callback({
      $executeRaw: async () => [],
      emailVerificationToken: {
        findFirst: async () => ({ id: "token-1", userId: user.id, user }),
        update: async () => ({})
      },
      gameAccount: {
        findFirst: async () => null,
        create: async () => ({})
      },
      pendingGameAccount: {
        findUnique: async () => ({ userId: user.id, gameLogin: "player1", encryptedPasswordHash, createdAt: new Date() }),
        delete: async () => ({})
      },
      user: {
        update: async () => ({ ...user, status: "active", emailVerifiedAt: new Date() })
      }
    });
  }) as unknown as typeof prisma.$transaction;
  const createGameAccount = mock.method(gameAccountService, "createAccount", async () => ({
    gameLogin: "player1",
    gameAccountId: "42"
  }));
  mock.method(securityEventsService, "record", async () => undefined);
  const termsAcceptedAt = new Date("2026-08-16T12:00:00.000Z");

  try {
    const pendingUser = await passwordSynchronizationService.createSynchronizedAccount({
      gameLogin: "player1",
      email: "player@example.org",
      password: "Royal@2026",
      termsAcceptedAt,
      requestInfo: {}
    });
    assert.equal(pendingUser.status, "pending_verification");
    assert.equal(createGameAccount.mock.callCount(), 0);
    assert.ok(encryptedPasswordHash);
    assert.equal(createdUserData?.termsAcceptedAt, termsAcceptedAt);

    phase = "verify";
    const activeUser = await passwordSynchronizationService.activatePendingGameAccount({
      userId: user.id,
      verificationTokenId: "token-1",
      requestInfo: {}
    });
    assert.equal(activeUser.status, "active");
    assert.equal(createGameAccount.mock.callCount(), 1);
    assert.equal(transactionCalls, 2);
  } finally {
    prisma.$transaction = originalTransaction;
    mock.restoreAll();
  }
});

test("cadastro com codigo valido grava convidador e convidado na mesma transacao", async () => {
  const originalTransaction = prisma.$transaction;
  let invitationData: Record<string, string> | null = null;
  const user = {
    id: "00000000-0000-0000-0000-000000000201",
    name: "guest",
    email: "guest@example.org",
    emailNormalized: "guest@example.org",
    passwordHash: "argon",
    role: "USER",
    status: "pending_verification",
    emailVerifiedAt: null
  };
  prisma.$transaction = (async (callback: (tx: unknown) => unknown) => callback({
    $executeRaw: async () => 0,
    user: { create: async () => user },
    pendingGameAccount: { deleteMany: async () => ({ count: 0 }), create: async () => ({}) },
    invitation: {
      create: async (args: { data: Record<string, string> }) => {
        invitationData = args.data;
        return args.data;
      }
    }
  })) as unknown as typeof prisma.$transaction;
  mock.method(securityEventsService, "record", async () => undefined);

  try {
    await passwordSynchronizationService.createSynchronizedAccount({
      gameLogin: "guest",
      email: "guest@example.org",
      password: "Royal@2026",
      termsAcceptedAt: new Date("2026-08-16T12:00:00.000Z"),
      requestInfo: {},
      invitation: {
        invitationCodeId: "00000000-0000-0000-0000-000000000301",
        inviterUserId: "00000000-0000-0000-0000-000000000302"
      }
    });
    assert.deepEqual(invitationData, {
      invitationCodeId: "00000000-0000-0000-0000-000000000301",
      inviterUserId: "00000000-0000-0000-0000-000000000302",
      invitedUserId: user.id
    });
  } finally {
    prisma.$transaction = originalTransaction;
    mock.restoreAll();
  }
});
