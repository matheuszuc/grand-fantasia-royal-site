import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";

test("endpoint Premium responde 404 quando a flag esta desativada", async () => {
  const previousEnabled = env.BATTLE_PASS_PREMIUM_ENABLED;
  const app = await buildApp();

  try {
    env.BATTLE_PASS_PREMIUM_ENABLED = false;
    const disabled = await app.inject({
      method: "POST",
      url: "/api/battle-pass/premium/order",
      headers: { "content-type": "application/json" },
      payload: {}
    });
    assert.equal(disabled.statusCode, 404);
    assert.equal(disabled.json().error.code, "BATTLE_PASS_PREMIUM_DISABLED");

    env.BATTLE_PASS_PREMIUM_ENABLED = true;
    const enabled = await app.inject({
      method: "POST",
      url: "/api/battle-pass/premium/order",
      headers: { "content-type": "application/json" },
      payload: {}
    });
    assert.notEqual(enabled.statusCode, 404);
  } finally {
    env.BATTLE_PASS_PREMIUM_ENABLED = previousEnabled;
    await app.close();
  }
});
