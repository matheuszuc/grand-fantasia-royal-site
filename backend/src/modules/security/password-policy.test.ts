import assert from "node:assert/strict";
import test from "node:test";

import { changePasswordSchema, loginSchema, registerSchema, resetPasswordSchema } from "../auth/auth.schemas.js";
import { gfCompatiblePasswordSchema, validatePasswordPolicy } from "./password-policy.js";

const accepted = ["abcd1234", "Senha123", "senha@123", "1234abcd", "Sen!ha@2026", "A1b2C3d4E5f6G7h8I9j0"];
const rejected = ["abcdefgh", "12345678", "abc123", "abcd123", "A1b2C3d4E5f6G7h8I9j0x", "senha#123", "senha 123", "senhá1234", ""];

test("politica de senha: 8-20 caracteres, letra e numero obrigatorios, simbolo opcional (@ ou !)", () => {
  for (const password of accepted) assert.equal(validatePasswordPolicy(password), true, password);
  for (const password of rejected) assert.equal(validatePasswordPolicy(password), false, password);
});

test("cadastro, redefinicao e troca de senha aplicam a mesma politica", () => {
  const base = { name: "jogador", email: "jogador@example.com", termsAccepted: true as const };
  assert.equal(registerSchema.safeParse({ ...base, password: "abcd1234" }).success, true);
  assert.equal(registerSchema.safeParse({ ...base, password: "abcdefgh" }).success, false);
  const token = "t".repeat(32);
  assert.equal(resetPasswordSchema.safeParse({ token, password: "senha@123" }).success, true);
  assert.equal(resetPasswordSchema.safeParse({ token, password: "12345678" }).success, false);
  assert.equal(
    changePasswordSchema.safeParse({ currentPassword: "x", newPassword: "Senha123", confirmPassword: "Senha123" }).success,
    true
  );
  assert.equal(
    changePasswordSchema.safeParse({ currentPassword: "x", newPassword: "abc123", confirmPassword: "abc123" }).success,
    false
  );
  assert.equal(gfCompatiblePasswordSchema.safeParse("abcd1234").success, true);
});

test("login nao valida formato: senhas antigas com simbolos continuam aceitas", () => {
  for (const password of ["Antiga#Senha$2020%", "Old@Pass!word10", "abc", "12345678", "só-símbolos!?#"]) {
    assert.equal(loginSchema.safeParse({ email: "jogador@example.com", password }).success, true, password);
  }
});
