import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { userRewardCycleService } from "./reward-cycle.service.js";

const rewardScaleApiKey = {
  id: "00000000-0000-0000-0000-000000000101",
  userId: "00000000-0000-0000-0000-000000000102",
  scope: "reward_scale",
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
