import assert from "node:assert/strict";
import test from "node:test";

// env antes do Prisma: importar @prisma/client primeiro faz o Prisma carregar backend/.env.
import "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import {
  DEDUPLICATED_EVENT_WINDOW_MS,
  isDuplicateRecentEvent,
  resetSecurityEventDeduplicationForTests,
  securityEventsService
} from "./security-events.service.js";

test.beforeEach(() => resetSecurityEventDeduplicationForTests());

function mockCreate(t: test.TestContext) {
  const original = prisma.securityEvent.create;
  const calls = { count: 0 };
  prisma.securityEvent.create = (async () => { calls.count += 1; return {} as never; }) as unknown as typeof prisma.securityEvent.create;
  t.after(() => { prisma.securityEvent.create = original; });
  return calls;
}

test("INVALID_SESSION repetido do mesmo IP grava um unico evento na janela", async (t) => {
  const create = mockCreate(t);
  const event = { eventType: "INVALID_SESSION", ip: "203.0.113.7", metadata: { reason: "session_not_found" } };

  for (let index = 0; index < 50; index += 1) await securityEventsService.record(event);
  assert.equal(create.count, 1);

  // Outro IP, outro motivo ou outro usuario sao eventos distintos.
  await securityEventsService.record({ ...event, ip: "203.0.113.8" });
  await securityEventsService.record({ ...event, metadata: { reason: "blocked_status" } });
  await securityEventsService.record({ ...event, userId: "00000000-0000-0000-0000-000000000009" });
  assert.equal(create.count, 4);
});

test("outros tipos de evento nao sao deduplicados", async (t) => {
  const create = mockCreate(t);
  for (let index = 0; index < 3; index += 1) {
    await securityEventsService.record({ eventType: "LOGIN_SUCCESS", ip: "203.0.113.7" });
  }
  assert.equal(create.count, 3);
});

test("a janela expira depois de 10 minutos", () => {
  const now = 1_000_000;
  assert.equal(isDuplicateRecentEvent("k", now), false);
  assert.equal(isDuplicateRecentEvent("k", now + DEDUPLICATED_EVENT_WINDOW_MS - 1), true);
  assert.equal(isDuplicateRecentEvent("k", now + DEDUPLICATED_EVENT_WINDOW_MS), false);
});
