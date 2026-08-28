import assert from "node:assert/strict";
import test from "node:test";

import { creditApBodySchema, sendItemBodySchema } from "./admin.schemas.js";

test("operacoes de jogo aplicam teto e confirmacao adicional de alto valor", () => {
  const base = { accountName: "player", confirmationCode: "normal" };
  assert.equal(creditApBodySchema.safeParse({ ...base, apAmount: 1_000_000 }).success, true);
  assert.equal(creditApBodySchema.safeParse({ ...base, apAmount: 1_000_001 }).success, false);
  assert.equal(creditApBodySchema.safeParse({ ...base, apAmount: 1_000_001, highValueConfirmationCode: "extra" }).success, true);
  assert.equal(creditApBodySchema.safeParse({ ...base, apAmount: 10_000_001, highValueConfirmationCode: "extra" }).success, false);
  assert.equal(sendItemBodySchema.safeParse({ ...base, itemId: 1, quantity: 101 }).success, false);
  assert.equal(sendItemBodySchema.safeParse({ ...base, itemId: 1, quantity: 101, highValueConfirmationCode: "extra" }).success, true);
  assert.equal(sendItemBodySchema.safeParse({ ...base, itemId: 1, quantity: 1_001, highValueConfirmationCode: "extra" }).success, false);
});
