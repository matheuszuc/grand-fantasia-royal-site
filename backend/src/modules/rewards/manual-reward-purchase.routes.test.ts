import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { authService } from "../auth/auth.service.js";
import { env } from "../../config/env.js";
import { sessionCookieName } from "../../config/cookies.js";
import { prisma } from "../../database/prisma.js";
import { csrfService } from "../security/csrf.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { sessionsService } from "../sessions/sessions.service.js";
import { manualRewardPurchaseService } from "./manual-reward-purchase.service.js";
import { manualPurchaseBodySchema } from "./manual-reward-purchase.routes.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";

test("somente ADMIN entra nas rotas da recarga manual; USER recebe 403", async () => {
  const app = await buildApp();
  let role = "USER";
  const current = mock.method(authService, "getCurrentUser", async () => ({
    id: "00000000-0000-4000-8000-000000000001", role, status: "active", emailVerified: true
  }) as never);
  try {
    const request = (url: string) => app.inject({ method: "GET", url, headers: { origin: "http://localhost:5173" } });
    assert.equal((await request("/admin/manual-reward-purchase/me")).statusCode, 403);
    assert.equal((await request("/admin/manual-reward-purchase/audit")).statusCode, 403);
    assert.equal((await app.inject({
      method: "POST", url: "/admin/manual-reward-purchase",
      headers: { origin: "http://localhost:5173", "content-type": "application/json" },
      payload: { userId: "00000000-0000-4000-8000-000000000001", amount: 40_000,
        externalReference: "PAYPAL-XYZ123", confirmationText: "player123" }
    })).statusCode, 403);
    assert.equal((await request("/admin/me")).statusCode, 403);
    assert.equal((await request("/admin/rewards/active-users")).statusCode, 401);
    role = "ADMIN";
    assert.equal((await request("/admin/manual-reward-purchase/me")).statusCode, 200);
  } finally {
    current.mock.restore();
    await app.close();
  }
});

test("schema da compra rejeita zero, negativos e valores alem do limite", () => {
  const body = {
    userId: "00000000-0000-4000-8000-000000000001",
    amount: 40_000,
    externalReference: "PAYPAL-XYZ123",
    confirmationText: "player123",
    confirmationCode: "test-code"
  };
  assert.equal(manualPurchaseBodySchema.safeParse(body).success, true);
  for (const amount of [0, -1, 1.5, 1_000_001]) {
    assert.equal(manualPurchaseBodySchema.safeParse({ ...body, amount }).success, false);
  }
  assert.equal(manualPurchaseBodySchema.safeParse({ ...body, externalReference: "   " }).success, false);
  assert.equal(manualPurchaseBodySchema.safeParse({ ...body, userId: "player123" }).success, false);
});

const INVALID_REFERENCES = [
  "", "   ", "a".repeat(201), "Life\nWise", "Life\rWise", "Life\u0000Wise", "Life\tWise", "Life Wise", "Life‮Wise"
];

test("schema com operationId aceita referencia livre de uma linha e preserva o texto", () => {
  const body = {
    userId: "00000000-0000-4000-8000-000000000001", amount: 5_000, externalReference: "Life Wise",
    confirmationText: "player123", confirmationCode: "test-code", operationId: "7C12D198-63AA-4E56-BF85-55D3AF4320AA"
  };
  for (const reference of ["Teste 2", "Life (Wise)", "Pagamento do José - Wise (2)", "PayPal / John (Compra 2)", "Life / Wise (27/09)", "Pagamento nº 2 - Wise", "a".repeat(200)]) {
    const parsed = manualPurchaseBodySchema.safeParse({ ...body, externalReference: ` ${reference} ` });
    assert.equal(parsed.success, true, reference);
    assert.equal(parsed.data?.externalReference, reference);
  }
  assert.equal(manualPurchaseBodySchema.parse(body).operationId, "7c12d198-63aa-4e56-bf85-55d3af4320aa");
  for (const reference of INVALID_REFERENCES) {
    assert.equal(manualPurchaseBodySchema.safeParse({ ...body, externalReference: reference }).success, false, JSON.stringify(reference));
  }
  assert.equal(manualPurchaseBodySchema.safeParse({ ...body, operationId: "not-a-uuid" }).success, false);
  // Frontend legado (sem operationId) continua restrito ao formato antigo.
  const { operationId: _omit, ...legacy } = body;
  assert.equal(manualPurchaseBodySchema.safeParse({ ...legacy, externalReference: "PAYPAL-XYZ123" }).success, true);
  assert.equal(manualPurchaseBodySchema.safeParse({ ...legacy, externalReference: "Teste 2" }).success, false);
});

test("POST exige role, CSRF, origem e codigo; rejeicao audita sem executar compra", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  const previousEnv = env.NODE_ENV;
  env.ADMIN_RESET_CONFIRMATION_CODE = "test-secret-123";
  env.NODE_ENV = "production";
  const app = await buildApp();
  let role = "ADMIN";
  const actorId = "00000000-0000-4000-8000-000000000001";
  const current = mock.method(authService, "getCurrentUser", async () => ({ id: actorId, role, status: "active", emailVerified: true }) as never);
  const session = mock.method(sessionsService, "findValidSession", async () => ({ userId: actorId, csrfTokenHash: "hash" }) as never);
  const csrf = mock.method(csrfService, "verifyToken", (token: string | undefined) => token === "valid-csrf");
  const security = mock.method(securityEventsService, "record", async () => undefined as never);
  const purchase = mock.method(manualRewardPurchaseService, "create", async () => ({ ok: true }) as never);
  const body = {
    userId: "00000000-0000-4000-8000-000000000002", amount: 40_000,
    externalReference: "PAYPAL-XYZ123", confirmationText: "player123", confirmationCode: "test-secret-123"
  };
  const startedAt = new Date();
  const send = (payload: Record<string, unknown> = body, origin = "http://localhost:5173", csrfToken?: string) => app.inject({
    method: "POST", url: "/admin/manual-reward-purchase",
    headers: { origin, "content-type": "application/json", cookie: `${sessionCookieName}=test-session`, ...(csrfToken ? { "x-csrf-token": csrfToken } : {}) },
    payload
  });
  try {
    role = "USER";
    assert.equal((await send(body, "http://localhost:5173", "valid-csrf")).statusCode, 403);
    role = "ADMIN";
    assert.equal((await send(body, "https://evil.example", "valid-csrf")).statusCode, 403);
    assert.equal((await send()).statusCode, 403);
    for (const confirmationCode of ["wrong-code", ""]) {
      const response = await send({ ...body, confirmationCode }, "http://localhost:5173", "valid-csrf");
      assert.equal(response.statusCode, 403);
      assert.doesNotMatch(response.body, /test-secret-123|wrong-code/);
    }
    assert.equal(purchase.mock.callCount(), 0);
    assert.equal(await prisma.walletTransaction.count({ where: { sourceType: "manual_external_purchase", sourceId: body.externalReference } }), 0);
    assert.equal(await prisma.userRewardCycleProgressEvent.count({ where: { sourceType: "manual_external_purchase", sourceId: body.externalReference } }), 0);
    const auditRows = await prisma.paymentAuditLog.findMany({ where: {
      actorId, eventType: "ADMIN_MANUAL_REWARD_PURCHASE", reason: "confirmation_code_rejected",
      createdAt: { gte: startedAt }
    } });
    assert.equal(auditRows.length, 2);
    for (const row of auditRows) {
      const serialized = JSON.stringify(row);
      assert.doesNotMatch(serialized, /test-secret-123|wrong-code/);
      assert.match(serialized, new RegExp(actorId));
    }
    assert.equal((await send(body, "http://localhost:5173", "valid-csrf")).statusCode, 200);
    assert.equal(purchase.mock.callCount(), 1);
    const operationId = "7c12d198-63aa-4e56-bf85-55d3af4320aa";
    assert.equal((await send({ ...body, externalReference: "Teste 2", operationId }, "http://localhost:5173", "valid-csrf")).statusCode, 200);
    const forwarded = purchase.mock.calls[1]?.arguments[0] as unknown as Record<string, unknown>;
    assert.equal(forwarded.operationId, operationId);
    assert.equal(forwarded.externalReference, "Teste 2");
    assert.equal("confirmationCode" in forwarded, false);
    const invalid = await send({ ...body, externalReference: INVALID_REFERENCES[3], operationId }, "http://localhost:5173", "valid-csrf");
    assert.equal(invalid.statusCode, 400);
    assert.match(invalid.body, /MANUAL_PURCHASE_INVALID_REFERENCE/);
    assert.equal(purchase.mock.callCount(), 2);
  } finally {
    purchase.mock.restore(); security.mock.restore(); csrf.mock.restore();
    session.mock.restore(); current.mock.restore();
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    env.NODE_ENV = previousEnv;
    await app.close();
  }
});

// A suite roda com NODE_ENV=development (bypass de origem); estes testes forcam
// producao para exercitar a checagem de Origin de verdade.
async function buildProductionApp() {
  const app = await buildApp();
  const previous = env.NODE_ENV;
  env.NODE_ENV = "production";
  const record = mock.method(securityEventsService, "record", async () => undefined as never);
  app.addHook("onClose", async () => { env.NODE_ENV = previous; record.mock.restore(); });
  return app;
}

function mockApiKey(scope: string) {
  return mock.method(adminApiKeyService, "findActiveBySecret", async (secret: string) => secret === "suk_valid" ? ({
    id: "key-audit", userId: "00000000-0000-4000-8000-0000000000aa", scopes: [scope],
    user: { id: "00000000-0000-4000-8000-0000000000aa", role: "ADMIN", status: "active" }
  }) as never : null);
}

test("GET /audit aceita X-Admin-Api-Key valida (orders_read) sem Origin nem cookie", async () => {
  const app = await buildProductionApp();
  const findKey = mockApiKey("orders_read");
  mock.method(adminApiKeyService, "touchLastUsed", async () => undefined as never);
  const originalTransaction = prisma.$transaction;
  let transactionCalls = 0;
  prisma.$transaction = (async () => {
    transactionCalls += 1;
    return [1, [{ id: "a1", gameLogin: "player1", email: "p@x.com", rcBefore: 0, rcAdded: 100, rcAfter: 100,
      externalReference: "REF", status: "delivered", performedBy: "admin", deliveredAt: null,
      createdAt: new Date(0), updatedAt: new Date(0) }]];
  }) as unknown as typeof prisma.$transaction;
  try {
    const response = await app.inject({
      method: "GET", url: "/admin/manual-reward-purchase/audit?page=1&limit=100&search=player",
      headers: { "x-admin-api-key": "suk_valid" }
    });
    assert.equal(response.statusCode, 200, response.body);
    const body = response.json();
    assert.deepEqual(body.pagination, { page: 1, limit: 100, total: 1, totalPages: 1 });
    assert.deepEqual(Object.keys(body.audits[0]).sort(), ["createdAt", "deliveredAt", "email", "externalReference",
      "gameLogin", "id", "performedBy", "rcAdded", "rcAfter", "rcBefore", "status", "updatedAt"]);
    assert.equal(transactionCalls, 1);
    // limit acima do maximo (100) continua rejeitado.
    const tooBig = await app.inject({
      method: "GET", url: "/admin/manual-reward-purchase/audit?limit=101", headers: { "x-admin-api-key": "suk_valid" }
    });
    assert.equal(tooBig.statusCode, 400);
  } finally {
    prisma.$transaction = originalTransaction;
    findKey.mock.restore();
    mock.restoreAll();
    await app.close();
  }
});

test("GET /audit rejeita key invalida ou de outro escopo, sem cair no fluxo de cookie", async () => {
  const app = await buildProductionApp();
  let findKey = mockApiKey("orders_read");
  const current = mock.method(authService, "getCurrentUser", async () => ({
    id: "00000000-0000-4000-8000-000000000001", role: "ADMIN", status: "active", emailVerified: true
  }) as never);
  try {
    const url = "/admin/manual-reward-purchase/audit";
    const invalid = await app.inject({ method: "GET", url,
      headers: { "x-admin-api-key": "suk_wrong", origin: "http://localhost:5173" } });
    assert.equal(invalid.statusCode, 401);
    findKey.mock.restore();
    findKey = mockApiKey("battle_pass");
    const wrongScope = await app.inject({ method: "GET", url, headers: { "x-admin-api-key": "suk_valid" } });
    assert.equal(wrongScope.statusCode, 403);
    assert.equal(current.mock.callCount(), 0);
  } finally {
    findKey.mock.restore();
    current.mock.restore();
    await app.close();
  }
});

test("GET /audit sem key e com origem estranha continua bloqueado", async () => {
  const app = await buildProductionApp();
  const current = mock.method(authService, "getCurrentUser", async () => ({
    id: "00000000-0000-4000-8000-000000000001", role: "ADMIN", status: "active", emailVerified: true
  }) as never);
  try {
    const response = await app.inject({ method: "GET", url: "/admin/manual-reward-purchase/audit",
      headers: { origin: "https://evil.example" } });
    assert.equal(response.statusCode, 403);
    assert.equal(current.mock.callCount(), 0);
  } finally {
    current.mock.restore();
    await app.close();
  }
});

test("rotas de escrita e demais leituras da recarga manual nao aceitam so a API key", async () => {
  const app = await buildProductionApp();
  const findKey = mockApiKey("*");
  try {
    const headers = { "x-admin-api-key": "suk_valid" };
    for (const url of ["/admin/manual-reward-purchase/me", "/admin/manual-reward-purchase/user?search=player"]) {
      assert.equal((await app.inject({ method: "GET", url, headers })).statusCode, 403, url);
    }
    const post = await app.inject({
      method: "POST", url: "/admin/manual-reward-purchase",
      headers: { ...headers, "content-type": "application/json" },
      payload: { userId: "00000000-0000-4000-8000-000000000001", amount: 100, externalReference: "PAYPAL-XYZ123",
        confirmationText: "player123", confirmationCode: "x" }
    });
    assert.equal(post.statusCode, 403);
    assert.equal(findKey.mock.callCount(), 0);
  } finally {
    findKey.mock.restore();
    await app.close();
  }
});
