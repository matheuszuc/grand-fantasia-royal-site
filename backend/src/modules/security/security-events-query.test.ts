import assert from "node:assert/strict";
import test from "node:test";

import { securityReportRepository } from "./security-report.repository.js";
import { securityReportService } from "./security-report.service.js";

test("eventos pesquisam e-mail normalizado e filtram pelo userId resolvido", async (t) => {
  let normalized = "";
  let capturedWhere: Record<string, unknown> | undefined;
  t.mock.method(securityReportRepository, "findUserByNormalizedEmail", async (email: string) => {
    normalized = email;
    return { id: "00000000-0000-0000-0000-000000000201", email: "jogador@example.com", name: "Jogador" };
  });
  t.mock.method(securityReportRepository, "countEvents", async (where: Parameters<typeof securityReportRepository.countEvents>[0]) => { capturedWhere = where as never; return 0; });
  t.mock.method(securityReportRepository, "findEvents", async () => []);

  const result = await securityReportService.getEvents({ date: "2026-09-18", email: " JOGADOR@EXAMPLE.COM " });
  assert.equal(normalized, "jogador@example.com");
  assert.equal(capturedWhere?.userId, "00000000-0000-0000-0000-000000000201");
  assert.equal(result.account?.email, "jogador@example.com");
  assert.deepEqual(result.items, []);
});

test("e-mail inexistente retorna pagina vazia sem consultar eventos", async (t) => {
  t.mock.method(securityReportRepository, "findUserByNormalizedEmail", async () => null);
  const count = t.mock.method(securityReportRepository, "countEvents", async () => 99);
  const result = await securityReportService.getEvents({ date: "2026-09-18", email: "missing@example.com" });
  assert.equal(result.pagination.total, 0);
  assert.equal(count.mock.callCount(), 0);
});

test("metadata retornada usa allowlist e nunca expoe token ou segredo", async (t) => {
  t.mock.method(securityReportRepository, "countEvents", async () => 1);
  t.mock.method(securityReportRepository, "findEvents", async () => [{
    id: "event-1", eventType: "LOGIN_REJECTED_RECAPTCHA", userId: null, ipHash: "hash",
    userAgent: null, createdAt: new Date("2026-09-18T12:00:00Z"), user: null,
    metadata: { reasonCode: "HOSTNAME_INVALID", score: 0.9, token: "never", secret: "never" }
  }] as never);
  const result = await securityReportService.getEvents({ date: "2026-09-18" });
  assert.deepEqual(result.items[0]?.sanitizedMetadata, { reasonCode: "HOSTNAME_INVALID", score: 0.9 });
});
