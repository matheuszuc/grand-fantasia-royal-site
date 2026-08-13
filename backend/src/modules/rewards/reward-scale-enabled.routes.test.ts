import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";

test("GET /api/rewards/status reflete REWARD_SCALE_ENABLED", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  const app = await buildApp();

  try {
    env.REWARD_SCALE_ENABLED = false;
    const disabledResponse = await app.inject({ method: "GET", url: "/api/rewards/status" });

    assert.equal(disabledResponse.statusCode, 200);
    assert.deepEqual(disabledResponse.json(), { enabled: false });

    env.REWARD_SCALE_ENABLED = true;
    const enabledResponse = await app.inject({ method: "GET", url: "/api/rewards/status" });

    assert.equal(enabledResponse.statusCode, 200);
    assert.deepEqual(enabledResponse.json(), { enabled: true });
  } finally {
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
  }
});

test("com REWARD_SCALE_ENABLED=false, os endpoints da Escala retornam 404 (sem expor a feature via API)", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  env.REWARD_SCALE_ENABLED = false;
  const app = await buildApp();

  try {
    const publicTiers = await app.inject({ method: "GET", url: "/api/rewards/tiers/public" });
    assert.equal(publicTiers.statusCode, 404);

    const scale = await app.inject({
      method: "POST",
      url: "/api/rewards/scale",
      headers: { "content-type": "application/json" },
      payload: {}
    });
    assert.equal(scale.statusCode, 404);

    const claim = await app.inject({
      method: "POST",
      url: "/api/rewards/tiers/rank_1/claim",
      headers: { "content-type": "application/json", "idempotency-key": "test-flag-disabled" },
      payload: {}
    });
    assert.equal(claim.statusCode, 404);
  } finally {
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
  }
});

test("com REWARD_SCALE_ENABLED=true (padrao), o endpoint publico continua respondendo normalmente", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  env.REWARD_SCALE_ENABLED = true;
  const app = await buildApp();

  try {
    const response = await app.inject({ method: "GET", url: "/api/rewards/tiers/public" });

    assert.equal(response.statusCode, 200);
    assert.ok(Array.isArray(response.json().tiers));
  } finally {
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
  }
});

test("as rotas admin da Escala continuam disponiveis (nao-404 de rota) mesmo com REWARD_SCALE_ENABLED=false", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  env.REWARD_SCALE_ENABLED = false;
  const app = await buildApp();

  try {
    const response = await app.inject({ method: "GET", url: "/admin/rewards/active-users" });

    // Sem API key a rota responde 401 (nao 404) - confirma que a rota admin
    // continua registrada e alcancavel mesmo com a Escala desligada para jogadores.
    assert.equal(response.statusCode, 401);
  } finally {
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
  }
});
