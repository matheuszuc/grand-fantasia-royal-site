import assert from "node:assert/strict";
import test from "node:test";

import { securityReportRepository, type SecurityEventRow } from "./security-report.repository.js";
import { SecurityReportService, sanitizeSecurityMetadata } from "./security-report.service.js";

const ipA = "a".repeat(64);
const userIds = Array.from({ length: 5 }, (_, index) => `00000000-0000-4000-8000-${String(index + 1).padStart(12, "0")}`);

function event(index: number, eventType: string, minute: number, userId: string | null, ipHash: string | null, metadata: unknown = null): SecurityEventRow {
  return {
    id: `10000000-0000-4000-8000-${String(index).padStart(12, "0")}`,
    eventType,
    userId,
    ipHash,
    userAgent: "Test Agent",
    metadata: metadata as never,
    createdAt: new Date(Date.UTC(2026, 7, 10, 3, minute, 0)),
    user: userId ? { email: `u${index}@example.test`, name: `U ${index}` } : null
  };
}

test("relatorio vazio preserva timeline e risco baixo", async (t) => {
  t.mock.method(securityReportRepository, "findEventsPage", async () => []);
  const report = await new SecurityReportService().getDailyReport("2026-08-10");
  assert.equal(report.summary.totalEvents, 0);
  assert.equal(report.risk.level, "low");
  assert.equal(report.timeline.items.length, 48);
  assert.ok(report.timeline.items.every((bucket) => bucket.totalEvents === 0));
});

test("relatorio correlaciona IP com contas, conta com IPs e mantém evento desconhecido", async (t) => {
  const rows: SecurityEventRow[] = [];
  for (let index = 0; index < 7; index += 1) {
    rows.push(event(index + 1, "LOGIN_FAILED", index % 3, userIds[index % 5]!, ipA));
  }
  for (let index = 1; index < 4; index += 1) {
    rows.push(event(20 + index, "LOGIN_FAILED", 10 + index, userIds[0]!, String(index).repeat(64)));
  }
  rows.push(event(30, "LOGIN_BLOCKED_RATE_LIMIT", 3, null, ipA));
  rows.push(event(31, "FUTURE_SECURITY_EVENT", 31, null, ipA));
  rows.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());
  t.mock.method(securityReportRepository, "findEventsPage", async () => rows);

  const report = await new SecurityReportService().getDailyReport("2026-08-10");
  assert.ok(report.correlations.some((item) => item.type === "IP_MULTI_ACCOUNT" && item.count === 5));
  assert.ok(report.correlations.some((item) => item.type === "ACCOUNT_MULTI_IP" && item.count === 4));
  assert.ok(report.correlations.some((item) => item.type === "IP_CONSECUTIVE_FAILURES"));
  assert.ok(report.correlations.some((item) => item.type === "IP_FAILURES_RATE_LIMITED"));
  assert.equal(report.suspects.byIp[0]?.ipHash, ipA);
  assert.equal(report.suspects.byIp[0]?.distinctKnownAccounts, 5);
  assert.equal(report.suspects.byAccount.find((item) => item.userId === userIds[0])?.distinctIpHashes, 4);
  assert.ok(report.summary.byGroup.some((group) => group.group === "Outros"));
  assert.ok(report.activity.normal.some((item) => item.eventType === "FUTURE_SECURITY_EVENT"));
  assert.equal(report.timeline.items[0]?.loginFailures, 10);
  assert.equal(report.timeline.items[0]?.rateLimits, 1);
  assert.equal(report.risk.level, "critical");
  assert.match(report.metricsNote, /eventos registrados/);
});

test("endpoint de eventos aplica filtros, paginação e sanitiza metadata", async (t) => {
  let received: Record<string, unknown> = {};
  t.mock.method(securityReportRepository, "findFilteredEvents", async (input: Parameters<typeof securityReportRepository.findFilteredEvents>[0]) => {
    received = input;
    return {
      total: 1,
      items: [event(1, "LOGIN_FAILED", 45, userIds[0]!, ipA, {
        reason: "invalid_credentials",
        locked: false,
        apiKeyId: "secret-id",
        token: "secret",
        requestId: "internal",
        referer: "https://example.test/login?token=secret#fragment"
      })]
    };
  });
  const response = await new SecurityReportService().getEvents({
    date: "2026-08-10", page: "2", pageSize: "25", group: "Login",
    severity: "low", userId: userIds[0], ipHash: ipA.toUpperCase(),
    startTime: "00:30", endTime: "02:00"
  });
  assert.equal(received.page, 2);
  assert.equal(received.pageSize, 25);
  assert.equal(received.ipHash, ipA);
  assert.deepEqual(received.includedEventTypes, ["LOGIN_SUCCESS", "LOGIN_FAILED", "LOGOUT", "INVALID_SESSION"]);
  assert.equal(response.pagination.totalPages, 1);
  assert.equal(response.items[0]?.ipHash, ipA);
  assert.deepEqual(response.items[0]?.sanitizedMetadata, {
    reason: "invalid_credentials",
    locked: false,
    referer: "https://example.test/login"
  });
  assert.equal("apiKeyId" in (response.items[0]?.sanitizedMetadata ?? {}), false);
  assert.equal(JSON.stringify(response).includes("secret"), false);
});

test("aceita tipo desconhecido quando filtros correspondem a Outros e severidade baixa", async (t) => {
  t.mock.method(securityReportRepository, "findFilteredEvents", async (input: Parameters<typeof securityReportRepository.findFilteredEvents>[0]) => {
    assert.deepEqual(input.includedEventTypes, ["NEW_SECURITY_SIGNAL"]);
    assert.equal(input.noMatches, false);
    return { total: 0, items: [] };
  });

  await new SecurityReportService().getEvents({
    date: "2026-09-13",
    eventType: "NEW_SECURITY_SIGNAL",
    group: "Outros",
    severity: "low"
  });
});

test("sanitização mantém apenas whitelist explícita", () => {
  assert.deepEqual(sanitizeSecurityMetadata({
    reason: "x", purpose: "login", score: 0.3, action: "auth",
    errorCodes: ["timeout", 123], origin: "https://safe.test/path?q=secret",
    emailHmac: "hidden", gameLogin: "hidden", apiKeyId: "hidden"
  }), {
    reason: "x", purpose: "login", score: 0.3, action: "auth",
    errorCodes: ["timeout"], origin: "https://safe.test/path"
  });
});

test("sanitização preserva diagnóstico reCAPTCHA sem token, segredo, IP ou e-mail", () => {
  assert.deepEqual(sanitizeSecurityMetadata({
    code: "RECAPTCHA_FAILED",
    reasonCode: "HOSTNAME_INVALID",
    score: 0.9,
    requiredScore: 0.5,
    action: "login",
    expectedAction: "login",
    hostnameValid: false,
    actionValid: true,
    scoreValid: true,
    timestampValid: true,
    errorCodes: [],
    token: "hidden",
    secret: "hidden",
    ip: "127.0.0.1",
    email: "hidden@example.test"
  }), {
    code: "RECAPTCHA_FAILED",
    reasonCode: "HOSTNAME_INVALID",
    score: 0.9,
    requiredScore: 0.5,
    action: "login",
    expectedAction: "login",
    hostnameValid: false,
    actionValid: true,
    scoreValid: true,
    timestampValid: true,
    errorCodes: []
  });
});
