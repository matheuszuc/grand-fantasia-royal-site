import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { securityReportService } from "./security-report.service.js";

const securityAuditApiKey = {
  id: "00000000-0000-0000-0000-000000000301",
  userId: "00000000-0000-0000-0000-000000000302",
  scope: "security_audit",
  user: {
    id: "00000000-0000-0000-0000-000000000302",
    role: "ADMIN",
    status: "active"
  }
};

test("rota daily-report esta registrada e exige API key", async () => {
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/security/daily-report?date=2026-08-01"
    });

    assert.equal(response.statusCode, 401);
    assert.doesNotMatch(response.body, /Route GET:\/admin\/security\/daily-report not found/);
  } finally {
    await app.close();
  }
});

test("daily-report retorna o relatorio do service com API key security_audit", async () => {
  const app = await buildApp();
  mock.method(adminApiKeyService, "findActiveBySecret", async () => securityAuditApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => securityAuditApiKey);
  const getDailyReport = mock.method(securityReportService, "getDailyReport", async () => ({
    date: "2026-08-01",
    summary: { totalEvents: 0, byGroup: [] }
  }));

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/security/daily-report?date=2026-08-01",
      headers: { "x-admin-api-key": "suk_test" }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(getDailyReport.mock.callCount(), 1);
    assert.equal(getDailyReport.mock.calls[0]!.arguments[0], "2026-08-01");
    assert.equal(response.json().date, "2026-08-01");
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("rota events exige API key", async () => {
  const app = await buildApp();
  try {
    const response = await app.inject({ method: "GET", url: "/admin/security/events?date=2026-08-01" });
    assert.equal(response.statusCode, 401);
  } finally {
    await app.close();
  }
});

test("events aceita security_audit e encaminha os filtros", async () => {
  const app = await buildApp();
  mock.method(adminApiKeyService, "findActiveBySecret", async () => securityAuditApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => securityAuditApiKey);
  const getEvents = mock.method(securityReportService, "getEvents", async () => ({
    date: "2026-08-01", pagination: { page: 1, pageSize: 50, total: 0, totalPages: 0 }, items: []
  }));
  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/security/events?date=2026-08-01&group=Login&page=1",
      headers: { "x-admin-api-key": "suk_test" }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(getEvents.mock.callCount(), 1);
    assert.deepEqual({ ...getEvents.mock.calls[0]!.arguments[0] }, { date: "2026-08-01", group: "Login", page: "1" });
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("events encaminha o filtro adicional por e-mail", async () => {
  const app = await buildApp();
  mock.method(adminApiKeyService, "findActiveBySecret", async () => securityAuditApiKey);
  mock.method(adminApiKeyService, "touchLastUsed", async () => securityAuditApiKey);
  const getEvents = mock.method(securityReportService, "getEvents", async () => ({
    date: "2026-09-18", pagination: { page: 1, pageSize: 50, total: 0, totalPages: 0 }, items: []
  }));
  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/security/events?date=2026-09-18&email=user%40example.com",
      headers: { "x-admin-api-key": "suk_test" }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(getEvents.mock.calls[0]!.arguments[0]!.email, "user@example.com");
  } finally {
    await app.close();
    mock.restoreAll();
  }
});
