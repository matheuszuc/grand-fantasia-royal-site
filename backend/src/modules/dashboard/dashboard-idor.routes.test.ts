import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { dashboardService } from "./dashboard.service.js";

test("painel ignora userId manipulado e resolve o usuario exclusivamente pela sessao", async () => {
  const app = await buildApp();
  const getDashboard = mock.method(
    dashboardService,
    "getCurrentUserDashboard",
    async (cookies: Record<string, string | undefined>) => ({ owner: "session-user", cookies }) as never
  );

  try {
    const response = await app.inject({
      method: "GET",
      url: "/users/me/dashboard?userId=00000000-0000-0000-0000-000000000999",
      headers: {
        cookie: "site_universe_session=session-owner",
        origin: "http://localhost:5173"
      }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(response.json().owner, "session-user");
    assert.equal(getDashboard.mock.callCount(), 1);
    const call = getDashboard.mock.calls[0];
    assert.ok(call);
    assert.equal(call.arguments.length, 2);
    assert.equal("userId" in call.arguments[0], false);
  } finally {
    getDashboard.mock.restore();
    await app.close();
  }
});
