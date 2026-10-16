import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { battlePassService } from "./battle-pass.service.js";
import { resetRateLimitsForTests } from "../security/rate-limit.js";

const wrongScopeApiKey = {
  id: "00000000-0000-0000-0000-000000000001",
  userId: "00000000-0000-0000-0000-000000000002",
  scopes: ["reward_scale"],
  user: {
    id: "00000000-0000-0000-0000-000000000002",
    role: "ADMIN",
    status: "active"
  }
};

const battlePassApiKey = {
  id: "00000000-0000-0000-0000-000000000011",
  userId: "00000000-0000-0000-0000-000000000012",
  scopes: ["battle_pass"],
  user: {
    id: "00000000-0000-0000-0000-000000000012",
    role: "ADMIN",
    status: "active"
  }
};
const confirmationCode = env.ADMIN_RESET_CONFIRMATION_CODE ?? "confirm";

test("listagem de jogadores exige autenticacao e scope battle_pass", async () => {
  const app = await buildApp();
  try {
    const anonymous = await app.inject({ method: "GET", url: "/api/admin/battle-pass/current/players" });
    assert.equal(anonymous.statusCode, 401);

    const findKey = mock.method(adminApiKeyService, "findActiveBySecret", async () => wrongScopeApiKey);
    const denied = await app.inject({ method: "GET", url: "/api/admin/battle-pass/current/players", headers: { "x-admin-api-key": "suk_test" } });
    assert.equal(denied.statusCode, 403);
    assert.equal(findKey.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("listagem administrativa repassa busca, filtro e paginação validados", async () => {
  const findKey = mock.method(adminApiKeyService, "findActiveBySecret", async () => battlePassApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const list = mock.method(battlePassService, "getCurrentSeasonPlayers", async () => ({
    season: { id: "season", status: "ACTIVE" },
    summary: { participants: 2, basic: 1, premium: 1, highestLevel: 7 },
    players: [], pagination: { page: 2, pageSize: 1, total: 1, totalPages: 1 }
  }));
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "GET", url: "/api/admin/battle-pass/current/players?page=2&pageSize=1&search=Ana&passType=PREMIUM",
      headers: { "x-admin-api-key": "suk_test" }
    });
    assert.equal(response.statusCode, 200);
    assert.deepEqual(list.mock.calls[0]?.arguments[0], { page: 2, pageSize: 1, search: "Ana", passType: "PREMIUM" });
    assert.equal(response.json().summary.premium, 1);
    assert.equal(findKey.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("rota da Life Admin Tool Node/Electron esta registrada e exige API key", async () => {
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "PUT",
      url: "/admin/battle-pass/rewards",
      headers: {
        "content-type": "application/json"
      },
      payload: {
        rewards: [],
        confirmationCode: "confirm"
      }
    });

    assert.equal(response.statusCode, 401);
    assert.doesNotMatch(response.body, /Route PUT:\/admin\/battle-pass\/rewards not found/);
  } finally {
    await app.close();
  }
});

test("endpoint oficial de recompensas do Passe continua registrado", async () => {
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "PUT",
      url: "/api/admin/battle-pass/current/rewards",
      headers: {
        "content-type": "application/json"
      },
      payload: {
        rewards: [],
        confirmationCode: "confirm"
      }
    });

    assert.equal(response.statusCode, 401);
    assert.doesNotMatch(response.body, /Route PUT:\/api\/admin\/battle-pass\/current\/rewards not found/);
  } finally {
    await app.close();
  }
});

test("reset de progresso do Passe rejeita requisicao sem confirmationCode", async () => {
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => battlePassApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const resetProgress = mock.method(
    battlePassService,
    "resetCurrentSeasonProgress",
    async () => {
      throw new Error("nao deveria ser chamado");
    }
  );
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/battle-pass/current/reset-progress",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {}
    });

    assert.equal(response.statusCode, 400);
    assert.equal(resetProgress.mock.callCount(), 0);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("reset de progresso do Passe usa scope battle_pass e o codigo de confirmacao administrativo", async () => {
  const seasonId = "22222222-2222-4222-8222-222222222222";
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => battlePassApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const resetProgress = mock.method(
    battlePassService,
    "resetCurrentSeasonProgress",
    async () => ({
      seasonId,
      affected: { claims: 2, entitlements: 1, progress: 2, xpEvents: 4 }
    })
  );
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/battle-pass/current/reset-progress",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: { confirmationCode }
    });
    const body = response.json();

    assert.equal(response.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.reset.seasonId, seasonId);
    assert.deepEqual(body.reset.affected, { claims: 2, entitlements: 1, progress: 2, xpEvents: 4 });
    assert.equal(resetProgress.mock.callCount(), 1);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("rota de compatibilidade rejeita API key sem scope battle_pass", async () => {
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => wrongScopeApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => wrongScopeApiKey);
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "PUT",
      url: "/admin/battle-pass/rewards",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        rewards: [],
        confirmationCode: "confirm"
      }
    });

    assert.equal(response.statusCode, 403);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 0);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("rota de catalogo da Tool esta registrada e exige API key", async () => {
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/battle-pass/catalog"
    });

    assert.equal(response.statusCode, 401);
    assert.doesNotMatch(response.body, /Route GET:\/admin\/battle-pass\/catalog not found/);
  } finally {
    await app.close();
  }
});

test("rota de catalogo diferencia catalogo nao inicializado", async () => {
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => battlePassApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const getCatalog = mock.method(
    battlePassService,
    "getCurrentBattlePassCatalog",
    async () => {
      throw new AppError(
        409,
        "BATTLE_PASS_CATALOG_NOT_INITIALIZED",
        "Catalogo do Passe de Batalha nao inicializado."
      );
    }
  );
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/battle-pass/catalog",
      headers: {
        "x-admin-api-key": "suk_test"
      }
    });
    const body = response.json();

    assert.equal(response.statusCode, 409);
    assert.equal(body.error.code, "BATTLE_PASS_CATALOG_NOT_INITIALIZED");
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(getCatalog.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("rota de catalogo rejeita API key sem scope battle_pass", async () => {
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => wrongScopeApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => wrongScopeApiKey);
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/battle-pass/catalog",
      headers: {
        "x-admin-api-key": "suk_test"
      }
    });

    assert.equal(response.statusCode, 403);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 0);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("Life Admin Tool Node/Electron alterna a visibilidade publica da temporada atual", async () => {
  const seasonId = "22222222-2222-4222-8222-222222222222";
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => battlePassApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const updateVisibility = mock.method(
    battlePassService,
    "updateCurrentSeasonVisibility",
    async (input: { isPubliclyVisible: boolean }) => ({
      id: seasonId,
      year: 2026,
      month: 8,
      status: "ACTIVE",
      isPubliclyVisible: input.isPubliclyVisible,
      startsAt: new Date("2026-08-01T03:00:00.000Z"),
      endsAt: new Date("2026-09-01T03:00:00.000Z"),
      createdAt: new Date("2026-08-01T03:00:00.000Z"),
      updatedAt: new Date("2026-08-01T03:00:00.000Z")
    })
  );
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/battle-pass/seasons/current/visibility",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: { isPubliclyVisible: false }
    });
    const body = response.json();

    assert.equal(response.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.season.id, seasonId);
    assert.equal(body.season.isPubliclyVisible, false);
    assert.equal(updateVisibility.mock.callCount(), 1);
    assert.equal(updateVisibility.mock.calls[0]?.arguments[0].isPubliclyVisible, false);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("toggle de visibilidade rejeita campos desconhecidos", async () => {
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => battlePassApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const updateVisibility = mock.method(
    battlePassService,
    "updateCurrentSeasonVisibility",
    async () => {
      throw new Error("nao deveria ser chamado");
    }
  );
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/battle-pass/seasons/current/visibility",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: { isPubliclyVisible: false, status: "CLOSED" }
    });

    assert.equal(response.statusCode, 400);
    assert.equal(updateVisibility.mock.callCount(), 0);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("rota granular da Tool atualiza somente a recompensa informada", async () => {
  const rewardId = "11111111-1111-4111-8111-111111111111";
  const seasonId = "22222222-2222-4222-8222-222222222222";
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => battlePassApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const updateReward = mock.method(
    battlePassService,
    "updateCurrentRewardById",
    async () => ({
      season: {
        id: seasonId,
        year: 2026,
        month: 7,
        status: "ACTIVE",
        startsAt: new Date("2026-07-01T03:00:00.000Z"),
        endsAt: new Date("2026-08-01T03:00:00.000Z"),
        createdAt: new Date("2026-07-01T03:00:00.000Z"),
        updatedAt: new Date("2026-07-01T03:00:00.000Z")
      },
      previous: {
        itemId: 1000,
        quantity: 1
      },
      reward: {
        rewardId,
        seasonId,
        level: 22,
        track: "PREMIUM",
        rewardType: "ITEM",
        itemId: 12345,
        itemName: "Item Teste",
        quantity: 2
      }
    })
  );
  const recordAudit = mock.method(battlePassService, "recordRewardUpdateAudit", async () => undefined);
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "PUT",
      url: `/admin/battle-pass/rewards/${rewardId}`,
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        itemId: 12345,
        quantity: 2,
        confirmationCode
      }
    });
    const body = response.json();

    assert.equal(response.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.reward.rewardId, rewardId);
    assert.equal(body.reward.level, 22);
    assert.equal(body.reward.track, "PREMIUM");
    assert.ok(updateReward.mock.calls[0]);
    assert.deepEqual(updateReward.mock.calls[0].arguments, [rewardId, { itemId: 12345, quantity: 2 }]);
    assert.equal(recordAudit.mock.callCount(), 1);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("endpoint granular por slot permite criar recompensa com catalogo vazio", async () => {
  const rewardId = "33333333-3333-4333-8333-333333333333";
  const seasonId = "22222222-2222-4222-8222-222222222222";
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => battlePassApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const upsertSlot = mock.method(
    battlePassService,
    "upsertCurrentRewardSlot",
    async () => ({
      season: {
        id: seasonId,
        year: 2026,
        month: 7,
        status: "ACTIVE",
        startsAt: new Date("2026-07-01T03:00:00.000Z"),
        endsAt: new Date("2026-08-01T03:00:00.000Z")
      },
      previous: null,
      created: true,
      reward: {
        rewardId,
        seasonId,
        level: 1,
        track: "FREE",
        rewardType: "ITEM",
        itemId: 40156,
        itemName: "Amuleto da Experiencia",
        quantity: 3
      }
    })
  );
  const recordAudit = mock.method(battlePassService, "recordRewardUpdateAudit", async () => undefined);
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "PUT",
      url: "/api/admin/battle-pass/current/levels/1/FREE",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        itemId: 40156,
        quantity: 3,
        confirmationCode
      }
    });
    const body = response.json();

    assert.equal(response.statusCode, 200);
    assert.equal(body.ok, true);
    assert.equal(body.created, true);
    assert.equal(body.reward.rewardId, rewardId);
    assert.equal(body.reward.level, 1);
    assert.equal(body.reward.track, "FREE");
    assert.ok(upsertSlot.mock.calls[0]);
    assert.deepEqual(upsertSlot.mock.calls[0].arguments, [
      1,
      "FREE",
      {
        itemId: 40156,
        quantity: 3,
        rewardType: "ITEM",
        confirmationCode
      }
    ]);
    assert.equal(recordAudit.mock.callCount(), 1);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("endpoint granular por slot atualiza sem exigir rewardId", async () => {
  const rewardId = "33333333-3333-4333-8333-333333333333";
  const seasonId = "22222222-2222-4222-8222-222222222222";
  mock.method(adminApiKeyService, "findActiveBySecret", async () => battlePassApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const upsertSlot = mock.method(
    battlePassService,
    "upsertCurrentRewardSlot",
    async () => ({
      season: {
        id: seasonId,
        year: 2026,
        month: 7,
        status: "ACTIVE",
        startsAt: new Date("2026-07-01T03:00:00.000Z"),
        endsAt: new Date("2026-08-01T03:00:00.000Z")
      },
      previous: {
        itemId: 40156,
        quantity: 3
      },
      created: false,
      reward: {
        rewardId,
        seasonId,
        level: 1,
        track: "FREE",
        rewardType: "ITEM",
        itemId: 40450,
        itemName: "Amuleto da Experiencia Maior",
        quantity: 4
      }
    })
  );
  const recordAudit = mock.method(battlePassService, "recordRewardUpdateAudit", async () => undefined);
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "PUT",
      url: "/admin/battle-pass/current/levels/1/FREE",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        itemId: 40450,
        quantity: 4,
        confirmationCode
      }
    });
    const body = response.json();

    assert.equal(response.statusCode, 200);
    assert.equal(body.created, false);
    assert.equal(body.reward.rewardId, rewardId);
    assert.equal(upsertSlot.mock.callCount(), 1);
    assert.equal(recordAudit.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("endpoint granular por slot remove somente a recompensa informada", async () => {
  const rewardId = "33333333-3333-4333-8333-333333333333";
  const seasonId = "22222222-2222-4222-8222-222222222222";
  mock.method(adminApiKeyService, "findActiveBySecret", async () => battlePassApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const deleteSlot = mock.method(
    battlePassService,
    "deleteCurrentRewardSlot",
    async () => ({
      season: {
        id: seasonId,
        year: 2026,
        month: 7,
        status: "ACTIVE",
        startsAt: new Date("2026-07-01T03:00:00.000Z"),
        endsAt: new Date("2026-08-01T03:00:00.000Z")
      },
      reward: {
        rewardId,
        seasonId,
        level: 1,
        track: "FREE",
        rewardType: "ITEM",
        itemId: 40450,
        quantity: 4
      }
    })
  );
  const recordAudit = mock.method(battlePassService, "recordRewardUpdateAudit", async () => undefined);
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "DELETE",
      url: "/admin/battle-pass/current/levels/1/FREE",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        confirmationCode
      }
    });
    const body = response.json();

    assert.equal(response.statusCode, 200);
    assert.equal(body.deleted, true);
    assert.equal(body.reward.rewardId, rewardId);
    assert.deepEqual(deleteSlot.mock.calls[0]?.arguments, [1, "FREE"]);
    assert.equal(recordAudit.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("GET atual retorna grade parcial sem exigir catalogo completo", async () => {
  const seasonId = "22222222-2222-4222-8222-222222222222";
  mock.method(adminApiKeyService, "findActiveBySecret", async () => battlePassApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  mock.method(
    battlePassService,
    "getCurrentSeasonWithRewards",
    async () => ({
      id: seasonId,
      year: 2026,
      month: 7,
      status: "ACTIVE",
      startsAt: new Date("2026-07-01T03:00:00.000Z"),
      endsAt: new Date("2026-08-01T03:00:00.000Z"),
      rewards: [
        {
          id: "33333333-3333-4333-8333-333333333333",
          level: 1,
          track: "FREE",
          rewardType: "ITEM",
          itemId: 40156,
          itemName: "Amuleto da Experiencia",
          quantity: 3
        }
      ]
    })
  );
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/api/admin/battle-pass/current",
      headers: {
        "x-admin-api-key": "suk_test"
      }
    });
    const body = response.json();

    assert.equal(response.statusCode, 200);
    assert.equal(body.season.id, seasonId);
    assert.equal(body.season.maxLevel, 25);
    assert.equal(body.summary.freeConfigured, 1);
    assert.equal(body.summary.premiumConfigured, 0);
    assert.equal(body.summary.expectedPerTrack, 25);
    assert.equal(body.levels.length, 25);
    assert.equal(body.levels[0].free.rewardId, "33333333-3333-4333-8333-333333333333");
    assert.equal(body.levels[0].premium, null);
    assert.equal(body.levels[1].free, null);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("endpoint granular rejeita nivel e track invalidos antes de salvar", async () => {
  mock.method(adminApiKeyService, "findActiveBySecret", async () => battlePassApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
  const upsertSlot = mock.method(battlePassService, "upsertCurrentRewardSlot", async () => ({}));
  const app = await buildApp();

  try {
    const invalidLevel = await app.inject({
      method: "PUT",
      url: "/api/admin/battle-pass/current/levels/0/FREE",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        itemId: 40156,
        quantity: 3,
        confirmationCode
      }
    });
    const invalidTrack = await app.inject({
      method: "PUT",
      url: "/api/admin/battle-pass/current/levels/1/VIP",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        itemId: 40156,
        quantity: 3,
        confirmationCode
      }
    });

    assert.equal(invalidLevel.statusCode, 400);
    assert.equal(invalidTrack.statusCode, 400);
    assert.equal(upsertSlot.mock.callCount(), 0);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("reset rejeita falta de autenticacao, escopo incorreto e confirmacao invalida sem deletar", async () => {
  const scenarios = [
    { key: battlePassApiKey, header: false, body: { confirmationCode }, status: 401 },
    { key: null, header: true, body: { confirmationCode }, status: 401 },
    { key: wrongScopeApiKey, header: true, body: { confirmationCode }, status: 403 },
    { key: battlePassApiKey, header: true, body: { confirmationCode: confirmationCode + "x" }, status: 403 },
    { key: battlePassApiKey, header: true, body: { confirmationCode: "" }, status: 400 },
    { key: battlePassApiKey, header: true, body: { confirmationCode, seasonId: "historical" }, status: 400 },
    { key: { ...battlePassApiKey, user: { ...battlePassApiKey.user, role: "USER" } }, header: true, body: { confirmationCode }, status: 403 }
  ];
  for (const scenario of scenarios) {
    resetRateLimitsForTests();
    mock.method(adminApiKeyService, "findActiveBySecret", async () => scenario.key);
    mock.method(adminApiKeyService, "touchLastUsed", async () => battlePassApiKey);
    const reset = mock.method(battlePassService, "resetCurrentSeasonProgress", async () => {
      throw new Error("reset nao autorizado");
    });
    const app = await buildApp();
    try {
      const response = await app.inject({
        method: "POST", url: "/api/admin/battle-pass/current/reset-progress",
        headers: { "content-type": "application/json", ...(scenario.header ? { "x-admin-api-key": "suk_test" } : {}) },
        payload: scenario.body
      });
      assert.equal(response.statusCode, scenario.status, response.body);
      assert.equal(reset.mock.callCount(), 0);
    } finally {
      await app.close();
      mock.restoreAll();
    }
  }
});
