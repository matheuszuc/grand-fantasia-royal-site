import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "../../utils/safe-error.js";
import { createGamePasswordHash } from "../game-account/game-account.service.js";
import { changePasswordSchema, registerSchema, resetPasswordSchema } from "../auth/auth.schemas.js";
import { runCompensatedUpdate } from "./password-synchronization.service.js";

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

  assert.equal(registerSchema.safeParse({ name: "player1", email: "player@example.org", password: valid }).success, true);
  assert.equal(resetPasswordSchema.safeParse({ token: "x".repeat(32), password: valid }).success, true);
  assert.equal(changePasswordSchema.safeParse({ currentPassword: "Old@2026aa", newPassword: valid, confirmPassword: valid }).success, true);

  for (const password of invalid) {
    assert.equal(registerSchema.safeParse({ name: "player1", email: "player@example.org", password }).success, false);
  }

  const maxLength = "Royal@2026abcdefghij";
  assert.equal(maxLength.length, 20);
  assert.equal(registerSchema.safeParse({ name: "player1", email: "player@example.org", password: maxLength }).success, true);
  assert.equal(registerSchema.safeParse({ name: "player1", email: "player@example.org", password: `${maxLength}k` }).success, false);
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
