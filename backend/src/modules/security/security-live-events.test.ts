import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "../../utils/safe-error.js";
import { securityReportRepository, type SecurityEventRow } from "./security-report.repository.js";
import { getLiveSecurityEvents } from "./security-report.service.js";

function event(id: string, minute: number, userId: string | null = null, metadata: unknown = null): SecurityEventRow {
  return {
    id,
    eventType: "LOGIN_FAILED",
    userId,
    ipHash: "a".repeat(64),
    userAgent: "Test Agent",
    metadata: metadata as never,
    createdAt: new Date(Date.UTC(2026, 8, 18, 12, minute, 0)),
    user: userId ? { email: `${id}@example.test`, name: `User ${id}` } : null
  };
}

test("carga inicial (sem since) devolve os eventos do repositorio na ordem ja fornecida (oldest-first)", async (t) => {
  // O repositorio ja e responsavel por buscar os N mais recentes e devolver
  // oldest-first (ver security-report.repository.test.ts); o service so precisa
  // repassar essa ordem sem embaralhar.
  const rows = [event("e1", 1), event("e2", 2), event("e3", 3)];
  t.mock.method(securityReportRepository, "findLiveEvents", async (input: { since?: Date; afterId?: string; take: number }) => {
    assert.equal(input.since, undefined);
    assert.equal(input.take, 50);
    return rows;
  });

  const result = await getLiveSecurityEvents({});
  assert.deepEqual(result.items.map((item) => item.id), ["e1", "e2", "e3"]);
  assert.equal(result.nextId, "e3");
  assert.equal(result.nextSince, rows[2]!.createdAt.toISOString());
});

test("poll incremental encaminha since/afterId e usa limit customizado", async (t) => {
  const since = new Date("2026-09-18T12:02:00.000Z");
  t.mock.method(securityReportRepository, "findLiveEvents", async (input: { since?: Date; afterId?: string; take: number }) => {
    assert.equal(input.since?.toISOString(), since.toISOString());
    assert.equal(input.afterId, "e2");
    assert.equal(input.take, 100);
    return [event("e4", 4)];
  });

  const result = await getLiveSecurityEvents({ since: since.toISOString(), afterId: "e2", limit: "100" });
  assert.deepEqual(result.items.map((item) => item.id), ["e4"]);
  assert.equal(result.nextId, "e4");
});

test("poll sem eventos novos mantem o cursor estavel (nao duplica nem regride)", async (t) => {
  const since = new Date("2026-09-18T12:05:00.000Z");
  t.mock.method(securityReportRepository, "findLiveEvents", async () => []);

  const result = await getLiveSecurityEvents({ since: since.toISOString(), afterId: "e5" });
  assert.deepEqual(result.items, []);
  assert.equal(result.nextSince, since.toISOString());
  assert.equal(result.nextId, "e5");
});

test("since invalido e rejeitado com 400", async () => {
  await assert.rejects(
    getLiveSecurityEvents({ since: "not-a-date" }),
    (error) => error instanceof AppError && error.statusCode === 400
  );
});

test("evento sem usuario associado devolve user: null sem quebrar", async (t) => {
  t.mock.method(securityReportRepository, "findLiveEvents", async () => [event("e6", 6, null)]);
  const result = await getLiveSecurityEvents({});
  assert.equal(result.items[0]!.user, null);
});

test("evento com usuario expoe apenas id/email/name, nunca campos sensiveis", async (t) => {
  t.mock.method(securityReportRepository, "findLiveEvents", async () => [
    event("e7", 7, "00000000-0000-4000-8000-000000000001", { reasonCode: "INVALID_PASSWORD", token: "should-never-appear", secret: "nope" })
  ]);
  const result = await getLiveSecurityEvents({});
  const item = result.items[0]!;
  assert.deepEqual(item.user, { id: "00000000-0000-4000-8000-000000000001", email: "e7@example.test", name: "User e7" });
  assert.deepEqual(item.sanitizedMetadata, { reasonCode: "INVALID_PASSWORD" });
});
