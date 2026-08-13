import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "./app.js";

test("operacoes que alteram estado nao ficam expostas como GET", async () => {
  const app = await buildApp();
  await app.ready();

  const stateChangingRoutes = [
    "/auth/csrf",
    "/auth/verify-email",
    "/orders/:orderNumber/status",
    "/api/daily-login/status",
    "/api/battle-pass/status",
    "/api/rewards/scale",
    "/api/integrations/discord/connect"
  ];

  for (const url of stateChangingRoutes) {
    assert.equal(app.hasRoute({ method: "POST", url }), true, `POST ausente: ${url}`);
    assert.equal(app.hasRoute({ method: "GET", url }), false, `GET mutavel presente: ${url}`);
  }

  // O callback e iniciado pelo redirect do provedor OAuth e, por protocolo,
  // permanece GET; toda iniciacao local do fluxo usa POST protegido por CSRF.
  assert.equal(
    app.hasRoute({ method: "GET", url: "/api/integrations/discord/callback" }),
    true
  );

  await app.close();
});
