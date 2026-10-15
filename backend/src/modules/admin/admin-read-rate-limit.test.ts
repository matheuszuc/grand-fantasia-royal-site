import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { authService } from "../auth/auth.service.js";
import { resetRateLimitsForTests } from "../security/rate-limit.js";
import { securityEventsService } from "../security/security-events.service.js";

// Auditoria 14/10 — listagens admin (/admin/users, /orders, /audit-logs) nao tinham
// rate limit de leitura. Uso normal (paginacao) passa; rajada acima do teto -> 429.
test("leituras admin aplicam adminReadRateLimit sem atrapalhar a paginacao", async (t) => {
  const previous = env.ADMIN_READ_RATE_LIMIT_MAX;
  env.ADMIN_READ_RATE_LIMIT_MAX = 6;
  resetRateLimitsForTests();
  t.mock.method(authService, "getCurrentUser", async () => ({
    id: "00000000-0000-0000-0000-000000000701",
    email: "admin@example.com",
    role: "ADMIN",
    status: "active"
  }) as never);
  const events = t.mock.method(securityEventsService, "record", async () => {});
  const app = await buildApp();
  const get = (url: string) => app.inject({ method: "GET", url, headers: { origin: "http://localhost:5173" } });

  try {
    // Uso normal: algumas paginas de cada listagem passam.
    for (const url of ["/admin/users?page=1", "/admin/users?page=2", "/admin/orders?page=1", "/admin/audit-logs?page=1", "/admin/audit-logs?page=2", "/admin/users?page=3"]) {
      assert.equal((await get(url)).statusCode, 200, url);
    }

    const blocked = await get("/admin/orders?page=2");
    assert.equal(blocked.statusCode, 429);
    assert.ok(events.mock.calls.some((call) => (call.arguments[0] as { eventType: string }).eventType === "ADMIN_READ_BLOCKED_RATE_LIMIT"));

    // /admin/me fica fora: o painel nao pode ser derrubado pelo limite de listagem.
    assert.equal((await get("/admin/me")).statusCode, 200);

    resetRateLimitsForTests();
    assert.equal((await get("/admin/audit-logs?page=1")).statusCode, 200, "janela nova libera o uso");
  } finally {
    env.ADMIN_READ_RATE_LIMIT_MAX = previous;
    resetRateLimitsForTests();
    await app.close();
  }
});
