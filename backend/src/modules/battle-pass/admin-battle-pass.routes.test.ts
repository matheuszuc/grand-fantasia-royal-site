import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";

const wrongScopeApiKey = {
  id: "00000000-0000-0000-0000-000000000001",
  userId: "00000000-0000-0000-0000-000000000002",
  scope: "reward_scale",
  user: {
    id: "00000000-0000-0000-0000-000000000002",
    role: "ADMIN",
    status: "active"
  }
};

test("rota de compatibilidade do Life Admin Tool esta registrada e exige API key", async () => {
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
