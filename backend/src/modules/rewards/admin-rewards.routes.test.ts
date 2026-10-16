import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { userRewardCycleService } from "./reward-cycle.service.js";

const rewardScaleApiKey = {
  id: "00000000-0000-0000-0000-000000000101",
  userId: "00000000-0000-0000-0000-000000000102",
  scopes: ["reward_scale"],
  user: {
    id: "00000000-0000-0000-0000-000000000102",
    role: "ADMIN",
    status: "active"
  }
};

test("rota active-users da Escala esta registrada e exige API key", async () => {
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/rewards/active-users"
    });

    assert.equal(response.statusCode, 401);
    assert.doesNotMatch(response.body, /Route GET:\/admin\/rewards\/active-users not found/);
  } finally {
    await app.close();
  }
});

test("reset geral da Tool usa API key reward_scale e confirmationText", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => rewardScaleApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => rewardScaleApiKey);
  const resetAll = mock.method(userRewardCycleService, "resetAllActiveCycles", async () => ({
    affectedUsers: 2,
    previousCycle: "1",
    newCycle: "2",
    resetAt: "2026-07-30T18:00:00.000Z",
    summary: {
      pointsCleared: 12000,
      claimsReset: 3
    }
  }));

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/rewards/reset",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        confirmationCode: "CONFIRMAR",
        confirmationText: "RESETAR TODAS",
        reason: "Inicio de novo ciclo"
      }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(resetAll.mock.callCount(), 1);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.equal(touchLastUsed.mock.callCount(), 1);
    assert.equal(response.json().affectedUsers, 2);
  } finally {
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("GET tier-items lista itens do rank (array vazio quando nao ha itens)", async () => {
  const app = await buildApp();
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => rewardScaleApiKey
  );
  mock.method(adminApiKeyService, "touchLastUsed", async () => rewardScaleApiKey);
  const listTierItems = mock.method(
    userRewardCycleService,
    "listTierItems",
    async () => ({ tierCode: "rank_1", items: [] })
  );

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/rewards/tier-items?tierCode=rank_1",
      headers: { "x-admin-api-key": "suk_test" }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(listTierItems.mock.callCount(), 1);
    assert.equal(findActiveBySecret.mock.callCount(), 1);
    assert.deepEqual(response.json().items, []);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("POST tier-items cria ou atualiza um item do rank", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  mock.method(adminApiKeyService, "findActiveBySecret", async () => rewardScaleApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => rewardScaleApiKey);
  const upsertTierItem = mock.method(
    userRewardCycleService,
    "upsertTierItem",
    async () => ({
      tierCode: "rank_1",
      item: {
        id: "00000000-0000-4000-8000-000000000201",
        itemName: "Pocao de Vida",
        itemDescription: null,
        gameItemId: "10001",
        quantity: 2,
        displayOrder: 0
      }
    })
  );

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/rewards/tier-items",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        confirmationCode: "CONFIRMAR",
        tierCode: "rank_1",
        itemName: "Pocao de Vida",
        gameItemId: "10001",
        quantity: 2,
        displayOrder: 0
      }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(upsertTierItem.mock.callCount(), 1);
    assert.equal(response.json().item.gameItemId, "10001");
  } finally {
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});

test("POST tier-items/delete remove um item do rank", async () => {
  const previousCode = env.ADMIN_RESET_CONFIRMATION_CODE;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  const app = await buildApp();
  mock.method(adminApiKeyService, "findActiveBySecret", async () => rewardScaleApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => rewardScaleApiKey);
  const deleteTierItem = mock.method(
    userRewardCycleService,
    "deleteTierItem",
    async () => ({ tierCode: "rank_1", id: "00000000-0000-4000-8000-000000000201" })
  );

  try {
    const response = await app.inject({
      method: "POST",
      url: "/admin/rewards/tier-items/delete",
      headers: {
        "content-type": "application/json",
        "x-admin-api-key": "suk_test"
      },
      payload: {
        confirmationCode: "CONFIRMAR",
        tierCode: "rank_1",
        id: "00000000-0000-4000-8000-000000000201"
      }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(deleteTierItem.mock.callCount(), 1);
    assert.equal(response.json().ok, true);
  } finally {
    env.ADMIN_RESET_CONFIRMATION_CODE = previousCode;
    await app.close();
    mock.restoreAll();
  }
});
