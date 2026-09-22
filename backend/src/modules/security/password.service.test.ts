import assert from "node:assert/strict";
import test from "node:test";

import { DUMMY_LOGIN_PASSWORD_HASH, PasswordService } from "./password.service.js";

class RecordingPasswordService extends PasswordService {
  readonly comparedHashes: string[] = [];

  override async verifyPassword(passwordHash: string, _password: string) {
    this.comparedHashes.push(passwordHash);
    return false;
  }
}

test("login compara Argon2id tanto para e-mail ausente quanto para senha incorreta", async () => {
  const service = new RecordingPasswordService();
  const existingHash = "$argon2id$v=19$m=19456,t=2,p=1$existing$safe";

  assert.equal(await service.verifyLoginPassword(null, "senha-informada"), false);
  assert.equal(await service.verifyLoginPassword(existingHash, "senha-incorreta"), false);
  assert.deepEqual(service.comparedHashes, [DUMMY_LOGIN_PASSWORD_HASH, existingHash]);
  assert.match(DUMMY_LOGIN_PASSWORD_HASH, /^\$argon2id\$/);
});

test("novos hashes usam m=47104,t=1 e hashes antigos (m=19456,t=2) continuam validos", async () => {
  const argon2 = (await import("argon2")).default;
  const service = new PasswordService();
  const newHash = await service.hashPassword("Royal!Test882");
  assert.match(newHash, /^\$argon2id\$v=19\$m=47104,t=1,p=1\$/);
  assert.match(DUMMY_LOGIN_PASSWORD_HASH, /^\$argon2id\$v=19\$m=47104,t=1,p=1\$/);

  const legacyHash = await argon2.hash("Royal!Test882", {
    type: argon2.argon2id, memoryCost: 19456, timeCost: 2, parallelism: 1
  });
  assert.equal(await service.verifyPassword(legacyHash, "Royal!Test882"), true);
  assert.equal(await service.verifyPassword(legacyHash, "errada"), false);
});
