import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { codexService } from "./codex.service.js";

type ListArgs = { page: number; limit: number; itemTypes?: number[] };

// Item 12 — `page` so era validado como > 0, entao ?page=50000000 virava um
// OFFSET gigante e forcava um sort/scan completo a cada requisicao; e a lista de
// `itemType` entrava sem teto no IN (...). A rota e publica quando
// WIKI_PUBLIC_ENABLED=true, entao ambos eram alcancaveis sem autenticacao.
test("codex limita page e a quantidade de itemTypes", async (t) => {
  const previous = env.WIKI_PUBLIC_ENABLED;
  env.WIKI_PUBLIC_ENABLED = true;

  const calls: ListArgs[] = [];
  t.mock.method(codexService, "listItems", async (args: ListArgs) => {
    calls.push(args);
    return { items: [], total: 0 };
  });

  const app = await buildApp();
  try {
    await app.inject("/api/codex/items?page=50000000");
    assert.equal(calls.at(-1)?.page, 1_000, "page precisa ser limitada a um teto");

    await app.inject("/api/codex/items?page=3");
    assert.equal(calls.at(-1)?.page, 3, "paginas reais nao podem ser alteradas");

    await app.inject("/api/codex/items?page=0");
    assert.equal(calls.at(-1)?.page, 1, "page invalida cai no padrao");

    const manyTypes = Array.from({ length: 500 }, (_, index) => index).join(",");
    await app.inject(`/api/codex/items?itemType=${manyTypes}`);
    assert.equal(calls.at(-1)?.itemTypes?.length, 32, "IN (...) precisa ter teto");

    await app.inject("/api/codex/items?itemType=7,8,9");
    assert.deepEqual(calls.at(-1)?.itemTypes, [7, 8, 9], "filtros reais preservados");

    // O teto de `limit` ja existia e continua valendo.
    await app.inject("/api/codex/items?limit=99999");
    assert.equal(calls.at(-1)?.limit, 120);
  } finally {
    env.WIKI_PUBLIC_ENABLED = previous;
    await app.close();
  }
});
