import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { invitationsService } from "./invitations.service.js";

const adminKey = {
  id: "00000000-0000-0000-0000-000000000501",
  userId: "00000000-0000-0000-0000-000000000502",
  scopes: ["invitations_read"],
  user: { id: "00000000-0000-0000-0000-000000000502", role: "ADMIN", status: "active" }
};

test("endpoint administrativo de convites exige API key e retorna resumo com detalhe", async () => {
  const app = await buildApp();
  mock.method(adminApiKeyService, "findActiveBySecret", async (secret: string) => secret === "suk_test" ? adminKey : null);
  mock.method(adminApiKeyService, "touchLastUsed", async () => adminKey);
  mock.method(invitationsService, "getAdminSummary", async () => ({
    inviters: [{
      userId: "owner-1",
      username: "GX",
      totalInvited: 1,
      invitees: [{ userId: "guest-1", username: "player1", characterName: "Heroi", currentStreak: 3, validated: false }]
    }]
  }));
  try {
    const unauthorized = await app.inject({ method: "GET", url: "/admin/invitations" });
    assert.equal(unauthorized.statusCode, 401);

    const response = await app.inject({
      method: "GET",
      url: "/admin/invitations",
      headers: { "x-admin-api-key": "suk_test" }
    });
    assert.equal(response.statusCode, 200);
    assert.equal(response.json().inviters[0].invitees[0].currentStreak, 3);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});
