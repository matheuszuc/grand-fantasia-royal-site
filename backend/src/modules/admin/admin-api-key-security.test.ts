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
