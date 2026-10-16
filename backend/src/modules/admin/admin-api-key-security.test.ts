import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { prisma } from "../../database/prisma.js";
import { adminApiKeyService } from "./admin-api-key.service.js";

test("API key de ADMIN suspenso ou excluido e rejeitada a cada uso", async () => {
  for (const status of ["suspended", "deleted"]) {
    const app = await buildApp();
    mock.method(adminApiKeyService, "findActiveBySecret", async () => ({
      id: `key-${status}`,
      userId: `user-${status}`,
      scope: "orders_read",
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
      scope: "orders_read",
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
    () => adminApiKeyService.createKey({ ...input, scope: "*" }),
    (error: unknown) => (error as { code?: string }).code === "API_KEY_WILDCARD_SCOPE_FORBIDDEN"
  );
  assert.equal(created.length, 0);

  const before = Date.now();
  await adminApiKeyService.createKey({ ...input, scope: "orders_read" });
  const expiresAt = created[0]?.expiresAt;
  assert.ok(expiresAt instanceof Date);
  const days = (expiresAt.getTime() - before) / 86_400_000;
  assert.ok(days > 89.9 && days <= 90.01, `expiracao padrao deveria ser 90 dias, foi ${days}`);
});

test("key \"*\" ja existente continua aceita pelo middleware (Life Admin Tool nao quebra)", async (t) => {
  t.mock.method(adminApiKeyService, "findActiveBySecret", async () => ({
    id: "legacy-wildcard", userId: "u", scope: "*", user: { id: "u", role: "ADMIN", status: "active" }
  }));
  t.mock.method(adminApiKeyService, "touchLastUsed", async () => ({}));
  const { requireAdminApiKey } = await import("../../middlewares/require-admin-api-key.js");
  const request = { headers: { "x-admin-api-key": "suk_legacy" } } as never as Parameters<ReturnType<typeof requireAdminApiKey>>[0];
  await requireAdminApiKey("password_reset")(request);
  assert.equal((request as unknown as { adminActor: { scope: string } }).adminActor.scope, "*");
});
