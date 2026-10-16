import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { rankingSeasonService } from "./ranking-season.service.js";

const actorId = "00000000-0000-4000-8000-000000000002";
const snapshotId = "00000000-0000-4000-8000-000000000003";

function apiKeyFor(scope: string) {
  return {
    id: "00000000-0000-4000-8000-000000000001",
    userId: actorId,
    scopes: [scope],
    user: { id: actorId, role: "ADMIN", status: "active" }
  };
}

function setupAuth(scope = "ranking_reset") {
  mock.method(adminApiKeyService, "findActiveBySecret", async () => apiKeyFor(scope));
  mock.method(adminApiKeyService, "touchLastUsed", async () => apiKeyFor(scope));
}

test("endpoints de fotografias administrativas exigem API key", async () => {
  const app = await buildApp();
  try {
    const responses = [
      await app.inject({ method: "GET", url: "/api/admin/ranking/admin-snapshots" }),
      await app.inject({ method: "GET", url: `/api/admin/ranking/admin-snapshots/${snapshotId}` }),
      await app.inject({ method: "POST", url: "/api/admin/ranking/admin-snapshots", payload: {}, headers: { "content-type": "application/json" } })
    ];
    for (const response of responses) {
      assert.equal(response.statusCode, 401);
      assert.doesNotMatch(response.body, /Route .* not found/);
    }
  } finally {
    await app.close();
  }
});

test("escopo diferente de ranking_reset nao acessa fotografias", async () => {
  setupAuth("orders_read");
  const capture = mock.method(rankingSeasonService, "captureAdminSnapshot", async () => { throw new Error("nao deveria ser chamado"); });
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/ranking/admin-snapshots",
      headers: { "content-type": "application/json", "x-admin-api-key": "test" },
      payload: {}
    });
    assert.equal(response.statusCode, 403);
    assert.equal(capture.mock.callCount(), 0);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("captura administrativa registra o ator e retorna 201", async () => {
  setupAuth();
  const capturedAt = new Date("2026-09-21T20:00:00.000Z");
  const capture = mock.method(rankingSeasonService, "captureAdminSnapshot", async (input: { initiatedBy?: string }) => ({
    id: snapshotId,
    capturedAt,
    capturedBy: input.initiatedBy ?? null,
    seasonStartedAt: null,
    playerCount: 2
  }));
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/admin/ranking/admin-snapshots",
      headers: { "content-type": "application/json", "x-admin-api-key": "test" },
      payload: {}
    });
    assert.equal(response.statusCode, 201);
    assert.equal(capture.mock.callCount(), 1);
    assert.deepEqual(capture.mock.calls[0]?.arguments, [{ initiatedBy: actorId }]);
    assert.equal(response.json().snapshot.id, snapshotId);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("lista paginada e detalhe usam somente o armazenamento administrativo", async () => {
  setupAuth();
  const list = mock.method(rankingSeasonService, "listAdminSnapshots", async () => ({
    items: [{ id: snapshotId, capturedAt: new Date(), capturedBy: actorId, seasonStartedAt: null, playerCount: 1 }],
    pagination: { page: 2, pageSize: 10, total: 11, totalPages: 2 }
  }));
  const get = mock.method(rankingSeasonService, "getAdminSnapshot", async () => ({
    id: snapshotId,
    capturedAt: new Date(),
    capturedBy: actorId,
    seasonStartedAt: null,
    playerCount: 1,
    ranking: [{ position: 1, playerName: "Hero", points: 2 }]
  }));
  const app = await buildApp();
  try {
    const listing = await app.inject({ method: "GET", url: "/api/admin/ranking/admin-snapshots?page=2&pageSize=10", headers: { "x-admin-api-key": "test" } });
    const detail = await app.inject({ method: "GET", url: `/api/admin/ranking/admin-snapshots/${snapshotId}`, headers: { "x-admin-api-key": "test" } });
    assert.equal(listing.statusCode, 200);
    assert.deepEqual(list.mock.calls[0]?.arguments, [2, 10]);
    assert.equal(detail.statusCode, 200);
    assert.deepEqual(get.mock.calls[0]?.arguments, [snapshotId]);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});
