import assert from "node:assert/strict";
import test, { mock } from "node:test";
import { gfDatabaseService } from "./gf-database.service.js";

test("snapshot manual bloqueia a linha GF e usa o saldo retornado pelo UPDATE", async () => {
  const calls: string[] = [];
  let released = false;
  const client = {
    query: async (sql: string, params?: unknown[]) => {
      calls.push(sql.trim().split(/\s+/).slice(0, 2).join(" "));
      if (sql.includes("FOR UPDATE")) return { rowCount: 1, rows: [{ pvalues: 2500 }] };
      if (sql.includes("RETURNING pvalues")) {
        assert.deepEqual(params, [12500, "player123"]);
        return { rowCount: 1, rows: [{ pvalues: 12500 }] };
      }
      return { rowCount: 0, rows: [] };
    },
    release: () => { released = true; }
  };
  const pool = mock.method(gfDatabaseService as unknown as Record<string, (...args: any[]) => any>, "getGamePool", () => ({ connect: async () => client }));
  try {
    const result = await gfDatabaseService.creditApWithBalanceSnapshot({ accountName: "player123", apAmount: 10000 });
    assert.deepEqual(result, { rcBefore: 2500, rcAdded: 10000, rcAfter: 12500 });
    assert.deepEqual(calls, ["BEGIN", "SELECT pvalues", "UPDATE tb_user", "COMMIT"]);
    assert.equal(released, true);
  } finally { pool.mock.restore(); }
});

test("snapshot manual rejeita retorno divergente e desfaz transacao GF", async () => {
  const calls: string[] = [];
  const client = {
    query: async (sql: string) => {
      calls.push(sql.trim().split(/\s+/)[0]!);
      if (sql.includes("FOR UPDATE")) return { rowCount: 1, rows: [{ pvalues: 100 }] };
      if (sql.includes("RETURNING pvalues")) return { rowCount: 1, rows: [{ pvalues: 999 }] };
      return { rowCount: 0, rows: [] };
    },
    release: () => {}
  };
  const pool = mock.method(gfDatabaseService as unknown as Record<string, (...args: any[]) => any>, "getGamePool", () => ({ connect: async () => client }));
  try {
    await assert.rejects(gfDatabaseService.creditApWithBalanceSnapshot({ accountName: "player123", apAmount: 10 }));
    assert.deepEqual(calls, ["BEGIN", "SELECT", "UPDATE", "ROLLBACK"]);
  } finally { pool.mock.restore(); }
});
