import assert from "node:assert/strict";
import test from "node:test";
import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { codexService } from "./codex.service.js";
import { battlePassService } from "../battle-pass/battle-pass.service.js";

test("Wiki visibility blocks public reads and preserves authenticated catalog reads", async (t) => {
  const previous = env.WIKI_PUBLIC_ENABLED;
  const list = t.mock.method(codexService, "listItems", async () => ({ items: [{ id: 1 }], total: 1 }));
  const detail = t.mock.method(codexService, "getItemById", async () => ({ id: 1 }));
  t.mock.method(adminApiKeyService, "findActiveBySecret", async (secret: string) => {
    if (secret === "invalid") return null;
    return { id: "key", userId: "admin", scopes: [secret], user: {
      role: secret === "player" ? "USER" : "ADMIN", status: secret === "inactive" ? "blocked" : "active"
    } };
  });
  t.mock.method(adminApiKeyService, "touchLastUsed", async () => {});
  t.mock.method(battlePassService, "getCurrentBattlePassCatalog", async () => ({ season: "current", rewards: [] }));
  const app = await buildApp();
  try {
    for (const enabled of [false, true]) {
      env.WIKI_PUBLIC_ENABLED = enabled;
      const status = await app.inject("/api/codex/status");
      assert.deepEqual(status.json(), { enabled });
      assert.equal(status.headers["cache-control"], "private, no-store");
      for (const url of ["/api/admin/battle-pass/catalog", "/admin/battle-pass/catalog"]) {
        const response = await app.inject({ method: "GET", url, headers: { "x-admin-api-key": "battle_pass" } });
        assert.equal(response.statusCode, 200);
        assert.deepEqual(response.json(), { season: "current", rewards: [] });
      }
      for (const url of ["/api/codex/items", "/api/codex/items?search=sword", "/api/codex/items/1"]) {
        const before = list.mock.callCount() + detail.mock.callCount();
        // Escopos ALHEIOS a Wiki nao abrem o catalogo. Antes qualquer key ativa de
        // admin passava, entao uma key emitida so para invitations_read lia o
        // catalogo inteiro com a Wiki publica desligada.
        const deniedHeaders = [
          {},
          { cookie: "session=ordinary-user" },
          { "x-admin-api-key": "invalid" },
          { "x-admin-api-key": "player" },
          { "x-admin-api-key": "inactive" },
          { "x-admin-api-key": "battle_pass" },
          { "x-admin-api-key": "reward_scale" },
          { "x-admin-api-key": "invitations_read" }
        ];
        for (const headers of deniedHeaders) {
          const response = await app.inject({ method: "GET", url, headers });
          assert.equal(response.statusCode, enabled ? 200 : 404);
        }
        if (!enabled) assert.equal(list.mock.callCount() + detail.mock.callCount(), before);
        // Somente o escopo dedicado e o curinga leem o catalogo.
        for (const scope of ["*", "wiki_read"]) {
          const response = await app.inject({ method: "GET", url, headers: { "x-admin-api-key": scope } });
          assert.equal(response.statusCode, 200);
          assert.equal(response.headers["cache-control"], "private, no-store");
          assert.deepEqual(response.json(), url.endsWith("/1") ? { id: 1 } : { items: [{ id: 1 }], total: 1 });
        }
      }
    }
  } finally {
    env.WIKI_PUBLIC_ENABLED = previous;
    await app.close();
  }
});
