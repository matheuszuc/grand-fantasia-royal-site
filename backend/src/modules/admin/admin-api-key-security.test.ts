import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { prisma } from "../../database/prisma.js";
import { randomUUID } from "node:crypto";

import { requireAdminApiKey } from "../../middlewares/require-admin-api-key.js";
import { AppError } from "../../utils/safe-error.js";
import { ADMIN_API_KEY_MAX_TTL_DAYS, adminApiKeyService } from "./admin-api-key.service.js";
import { getAdminApiKeysController } from "./admin.controller.js";
import { createApiKeyBodySchema, renewApiKeyBodySchema } from "./admin.schemas.js";

test("API key de ADMIN suspenso ou excluido e rejeitada a cada uso", async () => {
  for (const status of ["suspended", "deleted"]) {
    const app = await buildApp();
    mock.method(adminApiKeyService, "findActiveBySecret", async () => ({
      id: `key-${status}`,
      userId: `user-${status}`,
      scopes: ["orders_read"],
      user: { id: `user-${status}`, role: "ADMIN", status }
    }));

    try {
      const response = await app.inject({
        method: "GET",
        url: "/admin/orders/purchase-totals",
        headers: { "x-admin-api-key": "suk_test" }
      });
      assert.equal(response.statusCode, 403);
    } finally {
      await app.close();
      mock.restoreAll();
    }
  }
});

test("emissao rejeita ADMIN que nao esteja ativo", async () => {
  const originalFind = prisma.user.findUnique;
  const originalCreate = prisma.adminApiKey.create;
  let createCalls = 0;
  prisma.user.findUnique = (async () => ({ role: "ADMIN", status: "suspended" })) as unknown as typeof prisma.user.findUnique;
  prisma.adminApiKey.create = (async () => {
    createCalls += 1;
    return {} as never;
  }) as unknown as typeof prisma.adminApiKey.create;

  try {
    await assert.rejects(() => adminApiKeyService.createKey({
      userId: "00000000-0000-0000-0000-000000000001",
      label: "nao emitir",
      scopes: ["orders_read"],
      createdByUserId: "00000000-0000-0000-0000-000000000002"
    }));
    assert.equal(createCalls, 0);
  } finally {
    prisma.user.findUnique = originalFind;
    prisma.adminApiKey.create = originalCreate;
  }
});

test("migration revoga keys na mesma transacao de suspensao exclusao ou rebaixamento", () => {
  const sql = readFileSync(
    join(process.cwd(), "prisma/migrations/20260813000000_harden_admin_api_keys/migration.sql"),
    "utf8"
  );
  assert.match(sql, /AFTER UPDATE OF role, status ON users/i);
  assert.match(sql, /UPDATE admin_api_keys/i);
  assert.match(sql, /revoked_at IS NULL/i);
});

test("emissao de key com escopo \"*\" e recusada; escopo especifico sai sempre com expiracao", async (t) => {
  const created: Array<Record<string, unknown>> = [];
  const originalFind = prisma.user.findUnique;
  const originalCreate = prisma.adminApiKey.create;
  prisma.user.findUnique = (async () => ({ role: "ADMIN", status: "active" })) as unknown as typeof prisma.user.findUnique;
  prisma.adminApiKey.create = (async (args: { data: Record<string, unknown> }) => {
    created.push(args.data);
    return { ...args.data, id: "key", createdAt: new Date() } as never;
  }) as unknown as typeof prisma.adminApiKey.create;
  t.after(() => { prisma.user.findUnique = originalFind; prisma.adminApiKey.create = originalCreate; });
  const input = { userId: "00000000-0000-0000-0000-000000000001", label: "l", createdByUserId: "00000000-0000-0000-0000-000000000002" };

  await assert.rejects(
    () => adminApiKeyService.createKey({ ...input, scopes: ["*"] }),
    (error: unknown) => (error as { code?: string }).code === "API_KEY_WILDCARD_SCOPE_FORBIDDEN"
  );
  assert.equal(created.length, 0);

  const before = Date.now();
  await adminApiKeyService.createKey({ ...input, scopes: ["orders_read"] });
  const expiresAt = created[0]?.expiresAt;
  assert.ok(expiresAt instanceof Date);
  const days = (expiresAt.getTime() - before) / 86_400_000;
  assert.ok(days > 89.9 && days <= 90.01, `expiracao padrao deveria ser 90 dias, foi ${days}`);
});

test("key \"*\" ja existente continua aceita pelo middleware (Life Admin Tool nao quebra)", async (t) => {
  t.mock.method(adminApiKeyService, "findActiveBySecret", async () => ({
    id: "legacy-wildcard", userId: "u", scopes: ["*"], user: { id: "u", role: "ADMIN", status: "active" }
  }));
  t.mock.method(adminApiKeyService, "touchLastUsed", async () => ({}));
  const { requireAdminApiKey } = await import("../../middlewares/require-admin-api-key.js");
  const request = { headers: { "x-admin-api-key": "suk_legacy" } } as never as Parameters<ReturnType<typeof requireAdminApiKey>>[0];
  await requireAdminApiKey("password_reset")(request);
  const actor = (request as unknown as { adminActor: { scope: string; scopes: string[] } }).adminActor;
  assert.equal(actor.scope, "password_reset");
  assert.deepEqual(actor.scopes, ["*"]);
});

test("key com varios scopes autoriza cada um deles e nenhum outro", async (t) => {
  t.mock.method(adminApiKeyService, "findActiveBySecret", async () => ({
    id: "multi", userId: "u", scopes: ["orders_read", "reward_scale"], user: { id: "u", role: "ADMIN", status: "active" }
  }));
  t.mock.method(adminApiKeyService, "touchLastUsed", async () => ({}));
  const { requireAdminApiKey } = await import("../../middlewares/require-admin-api-key.js");
  const request = () => ({ headers: { "x-admin-api-key": "suk_multi" } }) as never as Parameters<ReturnType<typeof requireAdminApiKey>>[0];

  for (const scope of ["orders_read", "reward_scale"]) {
    const current = request();
    await requireAdminApiKey(scope)(current);
    assert.equal((current as unknown as { adminActor: { scope: string } }).adminActor.scope, scope);
  }
  await assert.rejects(() => requireAdminApiKey("password_reset")(request()), (error: unknown) =>
    (error as { statusCode?: number }).statusCode === 403);
});

test("createKey grava scopes sem repeticao e em ordem estavel; lista vazia e recusada", async (t) => {
  const created: Array<Record<string, unknown>> = [];
  const originalFind = prisma.user.findUnique;
  const originalCreate = prisma.adminApiKey.create;
  prisma.user.findUnique = (async () => ({ role: "ADMIN", status: "active" })) as unknown as typeof prisma.user.findUnique;
  prisma.adminApiKey.create = (async (args: { data: Record<string, unknown> }) => {
    created.push(args.data);
    return { ...args.data, id: "key", createdAt: new Date() } as never;
  }) as unknown as typeof prisma.adminApiKey.create;
  t.after(() => { prisma.user.findUnique = originalFind; prisma.adminApiKey.create = originalCreate; });
  const input = { userId: "00000000-0000-0000-0000-000000000001", label: "l", createdByUserId: "00000000-0000-0000-0000-000000000002" };

  await adminApiKeyService.createKey({ ...input, scopes: ["reward_scale", "orders_read", "reward_scale"] });
  assert.deepEqual(created[0]?.scopes, ["orders_read", "reward_scale"]);
  await assert.rejects(() => adminApiKeyService.createKey({ ...input, scopes: [] }));
  await assert.rejects(
    () => adminApiKeyService.createKey({ ...input, scopes: ["orders_read", "*"] }),
    (error: unknown) => (error as { code?: string }).code === "API_KEY_WILDCARD_SCOPE_FORBIDDEN"
  );
  assert.equal(created.length, 1);
});

test("corpo de emissao aceita scopes OU scope (legado), nunca os dois nem nenhum", async () => {
  const { createApiKeyBodySchema } = await import("./admin.schemas.js");
  const base = { userId: "00000000-0000-4000-8000-000000000001", label: "l" };
  assert.deepEqual(createApiKeyBodySchema.parse({ ...base, scopes: ["orders_read", "game_delivery"] }).scopes, ["orders_read", "game_delivery"]);
  assert.deepEqual(createApiKeyBodySchema.parse({ ...base, scope: "orders_read" }).scopes, ["orders_read"]);
  assert.equal(createApiKeyBodySchema.safeParse({ ...base }).success, false);
  assert.equal(createApiKeyBodySchema.safeParse({ ...base, scope: "orders_read", scopes: ["orders_read"] }).success, false);
  assert.equal(createApiKeyBodySchema.safeParse({ ...base, scopes: ["nao_existe"] }).success, false);
});

test("migration converte scope em scopes[] preservando keys antigas, inclusive \"*\"", () => {
  const sql = readFileSync(
    join(process.cwd(), "prisma/migrations/20261017000000_admin_api_key_scopes_array/migration.sql"),
    "utf8"
  );
  assert.match(sql, /UPDATE "admin_api_keys" SET "scopes" = ARRAY\["scope"\];/);
  assert.match(sql, /CHECK \(cardinality\("scopes"\) > 0\)/);
  assert.ok(sql.indexOf('SET "scopes"') < sql.indexOf('DROP COLUMN "scope"'), "backfill antes do drop");
});

test("banco recusa key com lista de scopes vazia", async (t) => {
  const userId = "00000000-0000-4000-8000-00000000a1a1";
  await prisma.user.create({ data: { id: userId, name: "scopes-check", email: `${userId}@example.test`,
    emailNormalized: `${userId}@example.test`, passwordHash: "x", role: "ADMIN", status: "active" } });
  t.after(async () => {
    await prisma.adminApiKey.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });
  const data = { userId, createdByUserId: userId, label: "l", keyPrefix: "suk_test" };
  await assert.rejects(() => prisma.adminApiKey.create({ data: { ...data, keyHash: "empty-scopes", scopes: [] } }));
  const ok = await prisma.adminApiKey.create({ data: { ...data, keyHash: "two-scopes", scopes: ["orders_read", "reward_scale"] } });
  assert.deepEqual(ok.scopes, ["orders_read", "reward_scale"]);
});

async function createActiveAdmin(t: { after: (fn: () => Promise<void>) => void }) {
  const userId = randomUUID();
  await prisma.user.create({ data: { id: userId, name: `ak${userId.slice(0, 8)}`, email: `${userId}@example.test`,
    emailNormalized: `${userId}@example.test`, passwordHash: "x", role: "ADMIN", status: "active" } });
  t.after(async () => {
    await prisma.adminApiKey.deleteMany({ where: { userId } });
    await prisma.user.deleteMany({ where: { id: userId } });
  });
  return userId;
}

function isBadRequest(error: unknown) {
  return error instanceof AppError && error.statusCode === 400;
}

test("criacao sem expiresInDays usa o padrao de 90 dias; 365 e o maximo aceito", async (t) => {
  const userId = await createActiveAdmin(t);
  const before = Date.now();
  const { record } = await adminApiKeyService.createKey({ userId, label: "padrao", scopes: ["orders_read"], createdByUserId: userId });
  assert.ok(record.expiresAt instanceof Date);
  const days = (record.expiresAt.getTime() - before) / 86_400_000;
  assert.ok(days > 89.9 && days <= 90.01, `expiracao padrao deveria ser 90 dias, foi ${days}`);

  const { record: max } = await adminApiKeyService.createKey({
    userId, label: "maximo", scopes: ["orders_read"], createdByUserId: userId, expiresInDays: ADMIN_API_KEY_MAX_TTL_DAYS
  });
  assert.ok(max.expiresAt instanceof Date);
});

test("validade acima de 365 dias e recusada com 400 na rota, na emissao e na renovacao", async (t) => {
  const userId = await createActiveAdmin(t);
  const body = { userId, label: "longa", scopes: ["orders_read"], expiresInDays: ADMIN_API_KEY_MAX_TTL_DAYS + 1 };
  assert.equal(createApiKeyBodySchema.safeParse(body).success, false);
  assert.equal(renewApiKeyBodySchema.safeParse({ expiresInDays: ADMIN_API_KEY_MAX_TTL_DAYS + 1 }).success, false);

  await assert.rejects(
    () => adminApiKeyService.createKey({ ...body, createdByUserId: userId }),
    isBadRequest
  );
  for (const invalid of [0, -1, 1.5]) {
    await assert.rejects(
      () => adminApiKeyService.createKey({ ...body, createdByUserId: userId, expiresInDays: invalid }),
      isBadRequest
    );
  }
  assert.equal(await prisma.adminApiKey.count({ where: { userId } }), 0);

  const { record } = await adminApiKeyService.createKey({ userId, label: "ok", scopes: ["orders_read"], createdByUserId: userId });
  await assert.rejects(() => adminApiKeyService.renew(record.id, ADMIN_API_KEY_MAX_TTL_DAYS + 1), isBadRequest);
  const unchanged = await prisma.adminApiKey.findUniqueOrThrow({ where: { id: record.id } });
  assert.equal(unchanged.expiresAt?.getTime(), record.expiresAt?.getTime());
});

test("escopo \"*\" e recusado com 400 API_KEY_WILDCARD_SCOPE_FORBIDDEN, sozinho ou junto de outros", async (t) => {
  const userId = await createActiveAdmin(t);
  // O parser da rota aceita "*" de proposito: quem responde e o servico, com o codigo explicito.
  assert.equal(createApiKeyBodySchema.safeParse({ userId, label: "w", scopes: ["*"] }).success, true);
  for (const scopes of [["*"], ["orders_read", "*"]]) {
    await assert.rejects(
      () => adminApiKeyService.createKey({ userId, label: "w", scopes, createdByUserId: userId }),
      (error: unknown) => isBadRequest(error) && (error as AppError).code === "API_KEY_WILDCARD_SCOPE_FORBIDDEN"
    );
  }
  assert.equal(await prisma.adminApiKey.count({ where: { userId } }), 0);
});

test("key expirada e recusada com 401; key antiga sem expiracao continua aceita", async (t) => {
  const userId = await createActiveAdmin(t);
  const { record, secret } = await adminApiKeyService.createKey({ userId, label: "exp", scopes: ["password_reset"], createdByUserId: userId });
  const call = () => {
    const request = { headers: { "x-admin-api-key": secret } } as never as Parameters<ReturnType<typeof requireAdminApiKey>>[0];
    return requireAdminApiKey("password_reset")(request);
  };

  await call();

  await prisma.adminApiKey.update({ where: { id: record.id }, data: { expiresAt: new Date(Date.now() - 1000) } });
  await assert.rejects(call, (error: unknown) => error instanceof AppError && error.statusCode === 401);
  assert.equal(await adminApiKeyService.renew(record.id), null, "key expirada nao pode ser renovada");

  await prisma.adminApiKey.update({ where: { id: record.id }, data: { expiresAt: null } });
  await call();
});

test("listagem sinaliza keys sem expiracao, expiradas e validas", async (t) => {
  const base = { userId: "u", label: "l", scopes: ["orders_read"], keyPrefix: "suk_x", lastUsedAt: null,
    createdAt: new Date(), revokedAt: null, revokedReason: null };
  t.mock.method(adminApiKeyService, "list", async () => [
    { ...base, id: "legacy", scopes: ["*"], expiresAt: null },
    { ...base, id: "expired", expiresAt: new Date(Date.now() - 60_000) },
    { ...base, id: "valid", expiresAt: new Date(Date.now() + 86_400_000) }
  ]);
  let sent: { apiKeys: Array<{ id: string; neverExpires: boolean; expirationStatus: string; expiresAt: string | null }> } | undefined;
  const reply = { send: (payload: typeof sent) => { sent = payload; } };

  await getAdminApiKeysController({} as never, reply as never);

  assert.deepEqual(
    sent?.apiKeys.map(({ id, neverExpires, expirationStatus, expiresAt }) => ({ id, neverExpires, expirationStatus, hasDate: expiresAt !== null })),
    [
      { id: "legacy", neverExpires: true, expirationStatus: "never", hasDate: false },
      { id: "expired", neverExpires: false, expirationStatus: "expired", hasDate: true },
      { id: "valid", neverExpires: false, expirationStatus: "valid", hasDate: true }
    ]
  );
});
