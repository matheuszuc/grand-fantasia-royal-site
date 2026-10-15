import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { codexService } from "./codex.service.js";

// Auditoria 14/10 — a busca publica da wiki aceitava termo sem teto e repassava
// % e _ direto ao ILIKE (curingas digitados viravam "qualquer coisa").
const BASE_ID = 991_200;
const ids = { gte: BASE_ID, lt: BASE_ID + 10 };

test("codex recusa termo de busca acima de 100 caracteres", async (t) => {
  const previous = env.WIKI_PUBLIC_ENABLED;
  env.WIKI_PUBLIC_ENABLED = true;
  const list = t.mock.method(codexService, "listItems", async () => ({ items: [], total: 0 }));
  const app = await buildApp();
  try {
    const tooLong = await app.inject(`/api/codex/items?search=${"a".repeat(101)}`);
    assert.equal(tooLong.statusCode, 400);
    assert.equal(list.mock.callCount(), 0, "termo longo nao pode chegar ao banco");

    const atLimit = await app.inject(`/api/codex/items?search=${"a".repeat(100)}`);
    assert.equal(atLimit.statusCode, 200);
    assert.equal(list.mock.callCount(), 1);
  } finally {
    env.WIKI_PUBLIC_ENABLED = previous;
    await app.close();
  }
});

test("codex trata % e _ do termo como texto literal", async () => {
  await prisma.item.deleteMany({ where: { id: ids } });
  await prisma.item.createMany({
    data: [
      { id: BASE_ID, name: "Zqx 100% Pocao", nameRaw: "raw1", iconName: "i" },
      { id: BASE_ID + 1, name: "Zqx 1000 Pocao", nameRaw: "raw2", iconName: "i" },
      { id: BASE_ID + 2, name: "Zqx_Arco", nameRaw: "raw3", iconName: "i" },
      { id: BASE_ID + 3, name: "ZqxAArco", nameRaw: "raw4", iconName: "i" }
    ]
  });
  try {
    const names = async (search: string) =>
      (await codexService.listItems({ page: 1, limit: 50, search })).items.map((item) => item.name).filter((name) => name.startsWith("Zqx")).sort();

    assert.deepEqual(await names("Zqx 100%"), ["Zqx 100% Pocao"]);
    assert.deepEqual(await names("Zqx_A"), ["Zqx_Arco"]);
    assert.deepEqual(await names("%"), ["Zqx 100% Pocao"]);
    assert.deepEqual((await names("Zqx")).length, 4, "busca comum continua funcionando");
  } finally {
    await prisma.item.deleteMany({ where: { id: ids } });
  }
});
