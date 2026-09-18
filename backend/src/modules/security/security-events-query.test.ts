import assert from "node:assert/strict";
import test from "node:test";

import { securityReportRepository } from "./security-report.repository.js";
import { securityReportService } from "./security-report.service.js";

test("eventos pesquisam e-mail normalizado e filtram pelo userId resolvido", async (t) => {
  let normalized = "";
  let capturedInput: Record<string, unknown> | undefined;
  t.mock.method(securityReportRepository, "findUserByNormalizedEmail", async (email: string) => {
    normalized = email;
    return { id: "00000000-0000-0000-0000-000000000201", email: "jogador@example.com", name: "Jogador" };
  });
  t.mock.method(securityReportRepository, "findFilteredEvents", async (input: Parameters<typeof securityReportRepository.findFilteredEvents>[0]) => {
    capturedInput = input;
    return { total: 0, items: [] };
  });

  const result = await securityReportService.getEvents({ date: "2026-09-18", email: " JOGADOR@EXAMPLE.COM " });
  assert.equal(normalized, "jogador@example.com");
  assert.equal(capturedInput?.userId, "00000000-0000-0000-0000-000000000201");
  assert.equal(result.account?.email, "jogador@example.com");
  assert.deepEqual(result.items, []);
});

test("e-mail inexistente retorna pagina vazia sem consultar linhas de eventos", async (t) => {
  t.mock.method(securityReportRepository, "findUserByNormalizedEmail", async () => null);
  const find = t.mock.method(securityReportRepository, "findFilteredEvents", async (input: Parameters<typeof securityReportRepository.findFilteredEvents>[0]) => {
    assert.equal(input.noMatches, true);
    return { total: 0, items: [] };
  });
  const result = await securityReportService.getEvents({ date: "2026-09-18", email: "missing@example.com" });
  assert.equal(result.pagination.total, 0);
  assert.equal(find.mock.callCount(), 1);
});

test("e-mail inválido é rejeitado antes de consultar conta ou eventos", async (t) => {
  const findUser = t.mock.method(securityReportRepository, "findUserByNormalizedEmail", async () => null);
  const findEvents = t.mock.method(securityReportRepository, "findFilteredEvents", async () => ({ total: 0, items: [] }));
  await assert.rejects(
    securityReportService.getEvents({ date: "2026-09-18", email: "email-invalido" }),
    (error: unknown) => error instanceof Error && error.message === "E-mail invalido."
  );
  assert.equal(findUser.mock.callCount(), 0);
  assert.equal(findEvents.mock.callCount(), 0);
});

test("metadata retornada usa allowlist e nunca expoe token ou segredo", async (t) => {
  t.mock.method(securityReportRepository, "findFilteredEvents", async () => ({
    total: 1,
    items: [{
      id: "event-1", eventType: "LOGIN_REJECTED_RECAPTCHA", userId: null, ipHash: "a".repeat(64),
      userAgent: null, createdAt: new Date("2026-09-18T12:00:00Z"), user: null,
      metadata: { reasonCode: "HOSTNAME_INVALID", score: 0.9, token: "never", secret: "never" }
    }] as never
  }));
  const result = await securityReportService.getEvents({ date: "2026-09-18" });
  assert.deepEqual(result.items[0]?.sanitizedMetadata, { reasonCode: "HOSTNAME_INVALID", score: 0.9 });
});
