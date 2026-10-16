import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { gfDatabaseService } from "./gf-database.service.js";

type Row = { id: number; given_name: string; account_name: string; level: number; class_id: number | null; deleted_time: number };

const rows: Row[] = [
  { id: 1, given_name: "Ativo", account_name: "conta1", level: 70, class_id: 4, deleted_time: 0 },
  { id: 2, given_name: "Deletado", account_name: "conta1", level: 65, class_id: 7, deleted_time: 1760000000 }
];

// Banco falso: so devolve deletados se a consulta esquecer o filtro deleted_time = 0.
function fakePool() {
  const queries: string[] = [];
  return {
    queries,
    pool: {
      query: async (sql: string) => {
        queries.push(sql);
        const filtered = /deleted_time\s*=\s*0/.test(sql) ? rows.filter((row) => row.deleted_time === 0) : rows;
        return { rows: filtered };
      }
    }
  };
}

test("personagem deletado (deleted_time <> 0) nao aparece no painel nem no mapa de avatares", async () => {
  const fake = fakePool();
  const getPool = mock.method(gfDatabaseService as unknown as { getStatsPool: () => unknown }, "getStatsPool", () => fake.pool);
  try {
    const profiles = await gfDatabaseService.getCharacterProfilesByAccountLogins(["conta1"]);
    assert.deepEqual(profiles.map((profile) => profile.name), ["Ativo"]);
    assert.deepEqual(profiles[0], { id: 1, name: "Ativo", level: 70, classId: 4 });

    const accounts = await gfDatabaseService.getAccountNamesByCharacterIds([1, 2]);
    assert.deepEqual([...accounts.keys()], [1]);

    const ranking = await gfDatabaseService.getActiveRankingCharacters(null, 50);
    assert.ok(ranking.every((row) => (row as unknown as Row).deleted_time === 0));

    for (const sql of fake.queries) assert.match(sql, /deleted_time\s*=\s*0/);
    assert.match(fake.queries[0] ?? "", /\bclass_id\b/);
    assert.match(fake.queries[0] ?? "", /\blevel\b/);
  } finally {
    getPool.mock.restore();
  }
});
