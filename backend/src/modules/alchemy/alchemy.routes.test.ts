import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { prisma } from "../../database/prisma.js";
import { authService } from "../auth/auth.service.js";
import { resetRateLimitsForTests } from "../security/rate-limit.js";
import { ALCHEMY_SEARCH_RATE_LIMIT } from "./alchemy.routes.js";
import { ALCHEMY_SEARCH_LIMIT } from "./alchemy.service.js";

const BASE_ID = 990_000_100;
const PREFIX = "Zzalquimia Teste";

async function seedItems() {
  await prisma.item.deleteMany({ where: { id: { gte: BASE_ID, lt: BASE_ID + 100 } } });
  await prisma.item.createMany({
    data: Array.from({ length: 30 }, (_, index) => ({
      id: BASE_ID + index,
      name: `${PREFIX} ${String(index).padStart(2, "0")}`,
      nameRaw: `raw_${index}`,
      iconName: `icon_${index}`,
      description: "descricao interna"
    }))
  });
}

async function withApp(run: (app: Awaited<ReturnType<typeof buildApp>>) => Promise<void>) {
  resetRateLimitsForTests();
  await seedItems();
  const app = await buildApp();
  try {
    await run(app);
  } finally {
    await app.close();
    await prisma.item.deleteMany({ where: { id: { gte: BASE_ID, lt: BASE_ID + 100 } } });
    resetRateLimitsForTests();
  }
}

const search = (app: Awaited<ReturnType<typeof buildApp>>, q: string) =>
  app.inject({ method: "GET", url: `/api/alchemy/items/search?q=${encodeURIComponent(q)}`, cookies: { gfr_session: "x".repeat(40) } });

test("busca de itens da alquimia exige login", async () => {
  await withApp(async (app) => {
    const response = await app.inject({ method: "GET", url: `/api/alchemy/items/search?q=${encodeURIComponent(PREFIX)}` });
    assert.equal(response.statusCode, 401);
  });
});

test("busca limita resultados e retorna apenas id, nome e icone", async (t) => {
  t.mock.method(authService, "getCurrentUser", async () => ({ id: "user-alchemy-1" }));
  await withApp(async (app) => {
    const response = await search(app, PREFIX);
    assert.equal(response.statusCode, 200);
    assert.equal(response.headers["cache-control"], "private, no-store");
    const { items } = response.json() as { items: Array<Record<string, unknown>> };
    assert.equal(items.length, ALCHEMY_SEARCH_LIMIT);
    for (const item of items) assert.deepEqual(Object.keys(item).sort(), ["iconUrl", "id", "name"]);
    assert.deepEqual(items[0], { id: BASE_ID, name: `${PREFIX} 00`, iconUrl: "/icons/icon_0.png" });
    assert.equal(JSON.stringify(items).includes("descricao interna"), false);
    assert.equal(JSON.stringify(items).includes("raw_"), false);
  });
});

test("busca por ID coloca o item exato primeiro e trata curingas como texto", async (t) => {
  t.mock.method(authService, "getCurrentUser", async () => ({ id: "user-alchemy-2" }));
  await withApp(async (app) => {
    const byId = (await search(app, String(BASE_ID + 7))).json() as { items: Array<{ id: number }> };
    assert.equal(byId.items[0]?.id, BASE_ID + 7);
    const wildcard = (await search(app, "%%")).json() as { items: unknown[] };
    assert.equal(wildcard.items.length, 0);
    assert.equal((await search(app, "a")).statusCode, 400);
  });
});

test("busca aplica rate limit por usuario", async (t) => {
  t.mock.method(authService, "getCurrentUser", async () => ({ id: "user-alchemy-3" }));
  await withApp(async (app) => {
    for (let index = 0; index < ALCHEMY_SEARCH_RATE_LIMIT.max; index += 1) {
      assert.equal((await search(app, PREFIX)).statusCode, 200);
    }
    const blocked = await search(app, PREFIX);
    assert.equal(blocked.statusCode, 429);
    assert.equal((blocked.json() as { code?: string; error?: { code?: string } }).error?.code ?? (blocked.json() as { code?: string }).code, "RATE_LIMITED");
  });
});
