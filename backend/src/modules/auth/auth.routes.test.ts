import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";

test("registra troca de senha e nao registra rotas de migracao", async () => {
  const app = await buildApp();
  await app.ready();

  assert.equal(app.hasRoute({ method: "POST", url: "/auth/change-password" }), true);
  assert.equal(app.hasRoute({ method: "POST", url: "/auth/csrf" }), true);
  assert.equal(app.hasRoute({ method: "GET", url: "/auth/csrf" }), false);
  assert.equal(app.hasRoute({ method: "POST", url: "/auth/verify-email" }), true);
  assert.equal(app.hasRoute({ method: "GET", url: "/auth/verify-email" }), false);
  assert.equal(app.hasRoute({ method: "POST", url: "/internal/game-events/player-entered-world" }), false);
  assert.equal(app.hasRoute({ method: "POST", url: "/api/account-migration/start" }), false);
  assert.equal(app.hasRoute({ method: "POST", url: "/api/account-migration/complete" }), false);
  assert.equal(app.hasRoute({ method: "GET", url: "/api/account-migration/status" }), false);

  await app.close();
});
