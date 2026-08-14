import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { authService } from "../auth/auth.service.js";

test("GET /admin/me bloqueia usuario comum com base na sessao reconsultada", async () => {
  const app = await buildApp();
  const getCurrentUser = mock.method(authService, "getCurrentUser", async () => ({
    id: "00000000-0000-0000-0000-000000000601",
    email: "usuario@example.com",
    role: "USER",
    status: "active"
  }) as never);

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/me",
      headers: { origin: "http://localhost:5173" }
    });

    assert.equal(response.statusCode, 403);
    assert.equal(response.json().error.code, "FORBIDDEN");
    assert.equal(getCurrentUser.mock.callCount(), 1);
  } finally {
    getCurrentUser.mock.restore();
    await app.close();
  }
});
