import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "../../utils/safe-error.js";
import {
  createGamePasswordHash,
  createGamePasswordValues
} from "../game-account/game-account.service.js";
import { changePasswordSchema, registerSchema, resetPasswordSchema } from "../auth/auth.schemas.js";
import { passwordService } from "./password.service.js";
import { validatePasswordPolicy } from "./password-policy.js";
import { runCompensatedUpdate } from "./password-synchronization.service.js";

test("MD5 do jogo usa hexadecimal de 32 caracteres", () => {
  assert.equal(createGamePasswordHash("password"), "5f4dcc3b5aa765d61d8327deb882cf99");
  assert.match(createGamePasswordHash("Royal@2026"), /^[a-f0-9]{32}$/);
});

test("mapeia senha em texto e MD5 para colunas distintas do jogo", () => {
  assert.deepEqual(createGamePasswordValues("Royal@2026"), {
    plainText: "Royal@2026",
    md5: "d2c0d6c89f1069e464083d328503b024"
  });
});

test("politica oficial aceita senhas validas", () => {
  assert.equal(validatePasswordPolicy("Royal@2026"), true);
  assert.equal(validatePasswordPolicy("Fantasia!123"), true);
  assert.equal(validatePasswordPolicy("MeuRoyal@1"), true);
});

test("politica oficial rejeita senhas sem requisitos obrigatorios", () => {
  assert.equal(validatePasswordPolicy("teste12345"), false);
  assert.equal(validatePasswordPolicy("royal2026"), false);
  assert.equal(validatePasswordPolicy("ROYAL2026"), false);
  assert.equal(validatePasswordPolicy("RoyalSenha!"), false);
  assert.equal(validatePasswordPolicy("Royal2026"), false);
  assert.equal(validatePasswordPolicy("Royal#2026"), false);
  assert.equal(validatePasswordPolicy("Royal 2026"), false);
  assert.equal(validatePasswordPolicy("Roy@2026"), false);
  assert.equal(validatePasswordPolicy("Royal@2026Royal@2026A"), false);
});

test("schemas de autenticacao compartilham a politica oficial", () => {
  const valid = "Royal@2026";

  assert.equal(registerSchema.safeParse({
    name: "player1",
    email: "player@example.org",
    password: "teste12345"
  }).success, false);
  assert.equal(registerSchema.safeParse({ name: "player1", email: "player@example.org", password: valid }).success, true);
  assert.equal(resetPasswordSchema.safeParse({ token: "x".repeat(32), password: valid }).success, true);
  assert.equal(changePasswordSchema.safeParse({ currentPassword: "Old@2026aa", newPassword: valid, confirmPassword: valid }).success, true);
});

test("registro continua usando Argon2id no banco do site", async () => {
  const hash = await passwordService.hashPassword("Royal@2026");

  assert.match(hash, /^\$argon2id\$/);
  assert.equal(await passwordService.verifyPassword(hash, "Royal@2026"), true);
});

test("validacao e hash nao registram senha, MD5 ou hash moderno", async () => {
  const captured: unknown[][] = [];
  const originalInfo = console.info;
  const originalWarn = console.warn;
  const originalError = console.error;
  const capture = (...args: unknown[]) => { captured.push(args); };

  console.info = capture;
  console.warn = capture;
  console.error = capture;
  try {
    validatePasswordPolicy("Royal@2026");
    await passwordService.hashPassword("Royal@2026");
  } finally {
    console.info = originalInfo;
    console.warn = originalWarn;
    console.error = originalError;
  }

  assert.deepEqual(captured, []);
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
