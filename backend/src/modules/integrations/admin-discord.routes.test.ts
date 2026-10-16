import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { prisma } from "../../database/prisma.js";

function apiKeyFor(scope: string) {
  return {
    id: "00000000-0000-0000-0000-000000000301",
    userId: "00000000-0000-0000-0000-000000000302",
    scopes: [scope],
    user: {
      id: "00000000-0000-0000-0000-000000000302",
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

type StubUser = {
  id: string;
  discordUserId: string | null;
  discordUsername: string | null;
  discordGlobalName: string | null;
  discordAvatar: string | null;
  discordLinkedAt: Date | null;
};

const linkedUser: StubUser = {
  id: "00000000-0000-0000-0000-000000000401",
  discordUserId: "123456789012345678",
  discordUsername: "royal_player",
  discordGlobalName: "Royal Player",
  discordAvatar: "avatar_hash",
  discordLinkedAt: new Date("2026-07-15T12:00:00Z")
};

const unlinkedUser: StubUser = {
  id: "00000000-0000-0000-0000-000000000402",
  discordUserId: null,
  discordUsername: null,
  discordGlobalName: null,
  discordAvatar: null,
  discordLinkedAt: null
};

// Stub minimo do prisma.user usado pelo usersService.findByEmail (via
// usersRepository.findByNormalizedEmail) e pelo repositorio padrao do
// DiscordIntegrationService (findByUserId/disconnect).
function stubUserModel(usersByEmailNormalized: Record<string, StubUser | null>) {
  const originalFindUnique = prisma.user.findUnique;
  const originalUpdate = prisma.user.update;
  const byId = new Map(
    Object.values(usersByEmailNormalized)
      .filter((u): u is StubUser => Boolean(u))
      .map((u) => [u.id, { ...u }])
  );

  prisma.user.findUnique = (async (args: { where: { emailNormalized?: string; id?: string } }) => {
    if (args.where.emailNormalized !== undefined) {
      return usersByEmailNormalized[args.where.emailNormalized] ?? null;
    }
    if (args.where.id !== undefined) {
      return byId.get(args.where.id) ?? null;
    }
    return null;
  }) as unknown as typeof prisma.user.findUnique;

  prisma.user.update = (async (args: { where: { id: string }; data: Record<string, unknown> }) => {
    const current = byId.get(args.where.id);
    if (!current) throw new Error("user not found");
    const updated = { ...current, ...args.data };
    byId.set(args.where.id, updated);
    return updated;
  }) as unknown as typeof prisma.user.update;

  return {
    restore: () => {
      prisma.user.findUnique = originalFindUnique;
      prisma.user.update = originalUpdate;
    }
  };
}

test("GET /admin/users/discord-link retorna dados do vinculo quando existe", async () => {
  const app = await buildApp();
  setupAuthMocks("discord_link");
  const userStub = stubUserModel({ "player@example.com": linkedUser });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/users/discord-link?email=player@example.com",
      headers: { "x-admin-api-key": "suk_test" }
    });

    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.linked, true);
    assert.equal(body.account.id, "123456789012345678");
    assert.equal(body.account.username, "royal_player");
  } finally {
    userStub.restore();
    await app.close();
    mock.restoreAll();
  }
});

test("GET /admin/users/discord-link retorna linked:false (sem erro) quando nao vinculado", async () => {
  const app = await buildApp();
  setupAuthMocks("discord_link");
  const userStub = stubUserModel({ "semdiscord@example.com": unlinkedUser });

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/users/discord-link?email=semdiscord@example.com",
      headers: { "x-admin-api-key": "suk_test" }
    });

    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.linked, false);
    assert.equal(body.account, null);
  } finally {
    userStub.restore();
    await app.close();
    mock.restoreAll();
  }
});

test("GET /admin/users/discord-link retorna 404 para email desconhecido", async () => {
  const app = await buildApp();
  setupAuthMocks("discord_link");
  const userStub = stubUserModel({});

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/users/discord-link?email=naoexiste@example.com",
      headers: { "x-admin-api-key": "suk_test" }
    });

    assert.equal(response.statusCode, 404);
  } finally {
    userStub.restore();
    await app.close();
    mock.restoreAll();
  }
});

test("GET /admin/users/discord-link rejeita API key ausente/invalida", async () => {
  const app = await buildApp();
  mock.method(adminApiKeyService, "findActiveBySecret", async () => null);

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/users/discord-link?email=player@example.com"
    });

    assert.equal(response.statusCode, 401);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("POST /admin/users/discord-link/unlink desvincula e gera auditoria", async () => {
  const app = await buildApp();
  setupAuthMocks("discord_link");
  const userStub = stubUserModel({ "player@example.com": linkedUser });
  const audit = stubPaymentAuditLogCreate();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/users/discord-link/unlink",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: { email: "player@example.com" }
    });

    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.ok, true);
    assert.equal(body.linked, false);

    assert.equal(audit.calls.length, 1);
    const auditCall = audit.calls[0] as {
      data: { eventType: string; success: boolean; userId: string | null };
    };
    assert.equal(auditCall.data.eventType, "ADMIN_DISCORD_UNLINK");
    assert.equal(auditCall.data.success, true);
    assert.equal(auditCall.data.userId, linkedUser.id);

    // Confirma que o vinculo foi de fato removido na "base" (repositorio padrao do
    // DiscordIntegrationService reflete no mesmo stub de prisma.user).
    const followUp = await app.inject({
      method: "GET",
      url: "/admin/users/discord-link?email=player@example.com",
      headers: { "x-admin-api-key": "suk_test" }
    });
    assert.equal(followUp.json().linked, false);
  } finally {
    audit.restore();
    userStub.restore();
    await app.close();
    mock.restoreAll();
  }
});

test("POST /admin/users/discord-link/unlink retorna 404 sem crashar quando nao ha vinculo", async () => {
  const app = await buildApp();
  setupAuthMocks("discord_link");
  const userStub = stubUserModel({ "semdiscord@example.com": unlinkedUser });
  const audit = stubPaymentAuditLogCreate();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/users/discord-link/unlink",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: { email: "semdiscord@example.com" }
    });

    assert.equal(response.statusCode, 404);
    assert.equal(audit.calls.length, 1);
    const auditCall = audit.calls[0] as { data: { success: boolean } };
    assert.equal(auditCall.data.success, false);
  } finally {
    audit.restore();
    userStub.restore();
    await app.close();
    mock.restoreAll();
  }
});

test("POST /admin/users/discord-link/unlink retorna 404 sem crashar para email desconhecido", async () => {
  const app = await buildApp();
  setupAuthMocks("discord_link");
  const userStub = stubUserModel({});
  const audit = stubPaymentAuditLogCreate();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/users/discord-link/unlink",
      headers: { "content-type": "application/json", "x-admin-api-key": "suk_test" },
      payload: { email: "naoexiste@example.com" }
    });

    assert.equal(response.statusCode, 404);
  } finally {
    audit.restore();
    userStub.restore();
    await app.close();
    mock.restoreAll();
  }
});

test("POST /admin/users/discord-link/unlink rejeita API key ausente/invalida", async () => {
  const app = await buildApp();
  mock.method(adminApiKeyService, "findActiveBySecret", async () => null);

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/users/discord-link/unlink",
      headers: { "content-type": "application/json" },
      payload: { email: "player@example.com" }
    });

    assert.equal(response.statusCode, 401);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});
