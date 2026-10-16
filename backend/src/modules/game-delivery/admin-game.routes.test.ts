import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { prisma } from "../../database/prisma.js";
import { gfDatabaseService } from "./gf-database.service.js";

function apiKeyFor(scope: string) {
  return {
    id: "00000000-0000-0000-0000-000000000201",
    userId: "00000000-0000-0000-0000-000000000202",
    scopes: [scope],
    user: {
      id: "00000000-0000-0000-0000-000000000202",
      role: "ADMIN",
      status: "active"
    }
  };
}

function setupAuthMocks(scope: string) {
  mock.method(adminApiKeyService, "findActiveBySecret", async () => apiKeyFor(scope));
  mock.method(adminApiKeyService, "touchLastUsed", async () => apiKeyFor(scope));
}

// node:test mock.method nao consegue interceptar prisma.paymentAuditLog.create (getter do
// client gerado, nao um metodo proprio do objeto). Stub manual, restaurado no finally.
function stubPaymentAuditLogCreate() {
  const original = prisma.paymentAuditLog.create;
  const calls: unknown[] = [];
  prisma.paymentAuditLog.create = (async (args: unknown) => {
    calls.push(args);
    return {} as never;
  }) as unknown as typeof prisma.paymentAuditLog.create;

  return {
    calls,
    restore: () => {
      prisma.paymentAuditLog.create = original;
    }
  };
}

function stubAdminGameIdempotencyStore() {
  const rows: Array<Record<string, any>> = [];
  const originalFindUnique = prisma.idempotencyKey.findUnique;
  const originalFindFirst = prisma.idempotencyKey.findFirst;
  const originalCreate = prisma.idempotencyKey.create;
  const originalUpdate = prisma.idempotencyKey.update;
  const originalUpdateMany = prisma.idempotencyKey.updateMany;

  prisma.idempotencyKey.findFirst = (async (args: any) => rows.find((row) =>
    row.scope === args.where.scope && row.userId === args.where.userId &&
    row.requestHash === args.where.requestHash && row.status === args.where.status
  ) ?? null) as typeof prisma.idempotencyKey.findFirst;

  prisma.idempotencyKey.findUnique = (async (args: any) => {
    const { scope, key } = args.where.scope_key;
    return rows.find((row) => row.scope === scope && row.key === key) ?? null;
  }) as typeof prisma.idempotencyKey.findUnique;
  prisma.idempotencyKey.create = (async (args: any) => {
    const row = { id: `idem-${rows.length + 1}`, ...args.data };
    rows.push(row);
    return row;
  }) as typeof prisma.idempotencyKey.create;
  prisma.idempotencyKey.update = (async (args: any) => {
    const row = rows.find((entry) => entry.id === args.where.id);
    if (!row) throw new Error("idempotency key not found");
    Object.assign(row, args.data);
    return row;
  }) as typeof prisma.idempotencyKey.update;
  prisma.idempotencyKey.updateMany = (async (args: any) => {
    const row = rows.find((entry) => entry.id === args.where.id && (!args.where.status || entry.status === args.where.status));
    if (!row) return { count: 0 };
    Object.assign(row, args.data);
    return { count: 1 };
  }) as typeof prisma.idempotencyKey.updateMany;

  return {
    rows,
    restore: () => {
      prisma.idempotencyKey.findUnique = originalFindUnique;
      prisma.idempotencyKey.findFirst = originalFindFirst;
      prisma.idempotencyKey.create = originalCreate;
      prisma.idempotencyKey.update = originalUpdate;
      prisma.idempotencyKey.updateMany = originalUpdateMany;
    }
  };
}

test("credit-ap funciona via backend com API key game_delivery", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  setupAuthMocks("game_delivery");
  mock.method(gfDatabaseService, "accountExists", async () => true);
  const creditAp = mock.method(gfDatabaseService, "creditAp", async () => undefined);
  const audit = stubPaymentAuditLogCreate();
  const idempotency = stubAdminGameIdempotencyStore();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/game/credit-ap",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: { accountName: "player1", apAmount: 100, confirmationCode: "CONFIRMAR" }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(creditAp.mock.callCount(), 1);
    assert.doesNotMatch(response.body, /Route POST:\/admin\/game\/credit-ap not found/);
  } finally {
    idempotency.restore();
    audit.restore();
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("send-item funciona via backend com API key game_delivery", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  setupAuthMocks("game_delivery");
  mock.method(gfDatabaseService, "accountExists", async () => true);
  const insertRewardBox = mock.method(gfDatabaseService, "insertRewardBox", async () => undefined);
  const audit = stubPaymentAuditLogCreate();
  const idempotency = stubAdminGameIdempotencyStore();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/game/send-item",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: { accountName: "player1", itemId: 500, quantity: 1, confirmationCode: "CONFIRMAR" }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(insertRewardBox.mock.callCount(), 1);
  } finally {
    idempotency.restore();
    audit.restore();
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("ban bloqueia conta GM (byauthority = 5) com 409, sem escrever no banco", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  setupAuthMocks("game_moderation");
  mock.method(gfDatabaseService, "getAccountAuthority", async () => ({
    exists: true,
    byauthority: 5
  }));
  const setAccountAuthority = mock.method(
    gfDatabaseService,
    "setAccountAuthority",
    async () => undefined
  );
  const audit = stubPaymentAuditLogCreate();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/game/ban",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: { accountName: "gmaccount", action: "ban", confirmationCode: "CONFIRMAR" }
    });

    assert.equal(response.statusCode, 409);
    assert.equal(setAccountAuthority.mock.callCount(), 0);
  } finally {
    audit.restore();
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("credit-ap com a mesma Idempotency-Key devolve replay sem duplicar o credito", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  setupAuthMocks("game_delivery");
  mock.method(gfDatabaseService, "accountExists", async () => true);
  const creditAp = mock.method(gfDatabaseService, "creditAp", async () => undefined);
  const audit = stubPaymentAuditLogCreate();
  const idempotency = stubAdminGameIdempotencyStore();
  const payload = {
    accountName: "player1",
    apAmount: 100,
    confirmationCode: "CONFIRMAR",
    idempotencyKey: "admin-credit-replay-001"
  };

  try {
    const first = await app.inject({
      method: "POST",
      url: "/admin/game/credit-ap",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload
    });
    const replay = await app.inject({
      method: "POST",
      url: "/admin/game/credit-ap",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload
    });

    assert.equal(first.statusCode, 200);
    assert.equal(replay.statusCode, 200);
    assert.deepEqual(replay.json(), first.json());
    assert.equal(creditAp.mock.callCount(), 1);
    assert.equal(idempotency.rows[0]?.status, "succeeded");
  } finally {
    idempotency.restore();
    audit.restore();
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("ban funciona normalmente para conta nao-GM", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  setupAuthMocks("game_moderation");
  mock.method(gfDatabaseService, "getAccountAuthority", async () => ({
    exists: true,
    byauthority: 0
  }));
  const setAccountAuthority = mock.method(
    gfDatabaseService,
    "setAccountAuthority",
    async () => undefined
  );
  const audit = stubPaymentAuditLogCreate();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/game/ban",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: { accountName: "player1", action: "ban", confirmationCode: "CONFIRMAR" }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(setAccountAuthority.mock.callCount(), 1);
    assert.equal(response.json().newByauthority, 255);
  } finally {
    audit.restore();
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("adjust-prestige rejeita prestigeId fora do catalogo conhecido", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  setupAuthMocks("game_prestige");
  const adjustPrestige = mock.method(gfDatabaseService, "adjustPrestige", async () => ({
    previousExp: 0,
    newExp: 0
  }));

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/game/adjust-prestige",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: {
        characterName: "Herói1",
        prestigeId: 999999,
        amount: 100,
        confirmationCode: "CONFIRMAR"
      }
    });

    assert.equal(response.statusCode, 400);
    assert.equal(adjustPrestige.mock.callCount(), 0);
  } finally {
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("adjust-prestige funciona para prestigeId valido do catalogo", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  setupAuthMocks("game_prestige");
  mock.method(gfDatabaseService, "resolvePlayerIdByCharacterName", async () => 42);
  const adjustPrestige = mock.method(gfDatabaseService, "adjustPrestige", async () => ({
    previousExp: 100,
    newExp: 200
  }));
  const audit = stubPaymentAuditLogCreate();
  const idempotency = stubAdminGameIdempotencyStore();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/game/adjust-prestige",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: {
        characterName: "Herói1",
        prestigeId: 1,
        amount: 100,
        confirmationCode: "CONFIRMAR"
      }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(adjustPrestige.mock.callCount(), 1);
    assert.equal(response.json().newExp, 200);
    assert.equal(response.json().prestigeName, "Kaslow");
  } finally {
    idempotency.restore();
    audit.restore();
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("acoes de jogo geram registro de auditoria (PaymentAuditLog) em sucesso e falha", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  setupAuthMocks("game_delivery");
  mock.method(gfDatabaseService, "accountExists", async () => false);
  const audit = stubPaymentAuditLogCreate();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/game/credit-ap",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: { accountName: "inexistente", apAmount: 100, confirmationCode: "CONFIRMAR" }
    });

    assert.equal(response.statusCode, 404);
    assert.equal(audit.calls.length, 1);
    const auditCall = audit.calls[0] as {
      data: { eventType: string; success: boolean; actorId: string | null };
    };
    assert.equal(auditCall.data.eventType, "ADMIN_GAME_CREDIT_AP");
    assert.equal(auditCall.data.success, false);
  } finally {
    audit.restore();
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});
