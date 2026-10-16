import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";

const origin = "http://localhost:5173";

test("perfil exige sessao: sem cookie, avatar e personagens respondem 401", async () => {
  const app = await buildApp();
  try {
    const characters = await app.inject({ method: "GET", url: "/api/profile/characters", headers: { origin } });
    assert.equal(characters.statusCode, 401);

    const avatar = await app.inject({
      method: "PUT",
      url: "/api/profile/avatar",
      headers: { origin, "content-type": "application/json" },
      payload: { avatarKey: "rubi" }
    });
    assert.equal(avatar.statusCode, 401);
  } finally {
    await app.close();
  }
});

test("avatar nao aceita GET nem POST (so PUT)", async () => {
  const app = await buildApp();
  try {
    for (const method of ["GET", "POST"] as const) {
      const response = await app.inject({ method, url: "/api/profile/avatar", headers: { origin } });
      assert.equal(response.statusCode, 404);
    }
  } finally {
    await app.close();
  }
});
