import assert from "node:assert/strict";
import test from "node:test";

import {
  createGamePasswordHash,
  createGamePasswordPair,
  GameAccountService
} from "./game-account.service.js";

const ORIGINAL_PASSWORD_20_CHARS = "Royal2026@PassWord!!";

type CapturedQuery = {
  sql: string;
  params: unknown[];
};

function createFakePool(captured: CapturedQuery[], database: "game" | "account") {
  const client = {
    async query(sql: string, params: unknown[] = []) {
      captured.push({ sql, params });

      if (/INSERT INTO tb_user/i.test(sql)) {
        return { rows: [{ mid: params[0], idnum: 123 }], rowCount: 1 };
      }

      return { rows: [], rowCount: 1 };
    },
    release() {
      return undefined;
    }
  };

  return {
    async connect() {
      return client;
    },
    async query(sql: string, params: unknown[] = []) {
      captured.push({ sql, params });

      if (database === "game" && /SELECT idnum FROM tb_user/i.test(sql)) {
        return { rows: [], rowCount: 0 };
      }
      if (database === "account" && /SELECT id FROM accounts/i.test(sql)) {
        return { rows: [], rowCount: 0 };
      }

      return { rows: [], rowCount: 0 };
    }
  };
}

test("createGamePasswordPair preserva senha original e calcula MD5 de 32 caracteres", () => {
  const original = ORIGINAL_PASSWORD_20_CHARS;
  const pair = createGamePasswordPair(original);

  assert.equal(pair.plainText, original);
  assert.equal(pair.md5, createGamePasswordHash(original));
  assert.match(pair.md5, /^[a-f0-9]{32}$/);
});

test("createAccount envia senha original para tb_user.password e MD5 para tb_user.pwd", async () => {
  const captured: CapturedQuery[] = [];
  const service = new GameAccountService();
  const original = ORIGINAL_PASSWORD_20_CHARS;
  const pair = createGamePasswordPair(original);

  Object.assign(service as unknown as { gamePool: unknown; accountPool: unknown }, {
    gamePool: createFakePool(captured, "game"),
    accountPool: createFakePool(captured, "account")
  });

  await service.createAccount({
    gameLogin: "player1",
    password: pair
  });

  const tbUserInsert = captured.find((query) => /INSERT INTO tb_user/i.test(query.sql));

  assert.ok(tbUserInsert);
  assert.equal(tbUserInsert.params[1], original);
  assert.equal(String(tbUserInsert.params[1]).length <= 20, true);
  assert.equal(tbUserInsert.params[2], pair.md5);
  assert.equal(String(tbUserInsert.params[2]).length, 32);
});

test("createAccount envia senha original para accounts.password", async () => {
  const captured: CapturedQuery[] = [];
  const service = new GameAccountService();
  const original = ORIGINAL_PASSWORD_20_CHARS;

  Object.assign(service as unknown as { gamePool: unknown; accountPool: unknown }, {
    gamePool: createFakePool(captured, "game"),
    accountPool: createFakePool(captured, "account")
  });

  await service.createAccount({
    gameLogin: "player1",
    password: createGamePasswordPair(original)
  });

  const accountsInsert = captured.find((query) => /INSERT INTO accounts/i.test(query.sql));

  assert.ok(accountsInsert);
  assert.equal(accountsInsert.params[2], original);
  assert.equal(String(accountsInsert.params[2]).length <= 20, true);
});

test("createAccount nunca envia hash moderno do site aos bancos do jogo", async () => {
  const captured: CapturedQuery[] = [];
  const service = new GameAccountService();
  const original = ORIGINAL_PASSWORD_20_CHARS;
  const siteHash = "$argon2id$v=19$m=65536,t=3,p=1$site-hash-must-not-leak";

  Object.assign(service as unknown as { gamePool: unknown; accountPool: unknown }, {
    gamePool: createFakePool(captured, "game"),
    accountPool: createFakePool(captured, "account")
  });

  const legacyLikeInput = {
    gameLogin: "player1",
    password: createGamePasswordPair(original),
    passwordHash: siteHash
  };

  await service.createAccount(legacyLikeInput);

  const sentParams = captured.flatMap((query) => query.params);

  assert.equal(sentParams.includes(siteHash), false);
  assert.equal(sentParams.includes(original), true);
  assert.equal(sentParams.includes(createGamePasswordHash(original)), true);
});
