import assert from "node:assert/strict";
import test from "node:test";

import {
  decryptPendingGamePasswordHash,
  encryptPendingGamePasswordHash
} from "./pending-game-account-crypto.js";

test("credencial GF pendente fica cifrada e pode ser recuperada apenas para ativacao", () => {
  const legacyHash = "d2c0d6c89f1069e464083d328503b024";
  const encrypted = encryptPendingGamePasswordHash(legacyHash);
  assert.notEqual(encrypted, legacyHash);
  assert.doesNotMatch(encrypted, new RegExp(legacyHash));
  assert.equal(decryptPendingGamePasswordHash(encrypted), legacyHash);
});
