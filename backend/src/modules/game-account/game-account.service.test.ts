import assert from "node:assert/strict";
import test from "node:test";

import {
  createGamePasswordHash,
  GameAccountService
} from "./game-account.service.js";

const ORIGINAL_PASSWORD = "royal2026senha";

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

test("createGamePasswordHash gera MD5 de 32 caracteres, nunca a senha original", () => {
  const hash = createGamePasswordHash(ORIGINAL_PASSWORD);

  assert.match(hash, /^[a-f0-9]{32}$/);
  assert.notEqual(hash, ORIGINAL_PASSWORD);
});

test("createAccount grava o MESMO hash MD5 em tb_user.password e tb_user.pwd", async () => {
  const captured: CapturedQuery[] = [];
  const service = new GameAccountService();
  const passwordHash = createGamePasswordHash(ORIGINAL_PASSWORD);

  Object.assign(service as unknown as { gamePool: unknown; accountPool: unknown }, {
    gamePool: createFakePool(captured, "game"),
    accountPool: createFakePool(captured, "account")
  });

  await service.createAccount({
    gameLogin: "player1",
    passwordHash
  });

  const tbUserInsert = captured.find((query) => /INSERT INTO tb_user/i.test(query.sql));

  assert.ok(tbUserInsert);
  assert.equal(tbUserInsert.params[1], passwordHash);
  assert.equal(String(tbUserInsert.params[1]).length, 32);
});

test("createAccount grava o hash MD5 (nao a senha original) em accounts.password", async () => {
  const captured: CapturedQuery[] = [];
  const service = new GameAccountService();
  const passwordHash = createGamePasswordHash(ORIGINAL_PASSWORD);

  Object.assign(service as unknown as { gamePool: unknown; accountPool: unknown }, {
    gamePool: createFakePool(captured, "game"),
    accountPool: createFakePool(captured, "account")
  });

  await service.createAccount({
    gameLogin: "player1",
    passwordHash
  });

  const accountsInsert = captured.find((query) => /INSERT INTO accounts/i.test(query.sql));

  assert.ok(accountsInsert);
  assert.equal(accountsInsert.params[2], passwordHash);
  assert.equal(String(accountsInsert.params[2]).length, 32);
});

test("createAccount NUNCA envia a senha em texto puro para os bancos do jogo", async () => {
  const captured: CapturedQuery[] = [];
  const service = new GameAccountService();
  const passwordHash = createGamePasswordHash(ORIGINAL_PASSWORD);

  Object.assign(service as unknown as { gamePool: unknown; accountPool: unknown }, {
    gamePool: createFakePool(captured, "game"),
    accountPool: createFakePool(captured, "account")
  });

  await service.createAccount({
    gameLogin: "player1",
    passwordHash
  });

  const sentParams = captured.flatMap((query) => query.params);

  assert.equal(sentParams.includes(ORIGINAL_PASSWORD), false);
  assert.equal(sentParams.includes(passwordHash), true);
});