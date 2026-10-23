import assert from "node:assert/strict";
import test, { mock } from "node:test";
import pg from "pg";

import { env } from "../../config/env.js";
import { BATTLEFIELD_RECORDS_SQL, GM_PRIVILEGE_MIN, gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { rankingRecordsService, toRecordEntries } from "./ranking-records.service.js";

// Executa o SQL real num schema temporario do Postgres de teste (nunca no GF DB).
async function withGfSchema(seed: string, run: (client: pg.PoolClient) => Promise<void>) {
  const pool = new pg.Pool({ connectionString: process.env.DATABASE_URL?.replace(/\?.*$/, ""), max: 1 });
  const client = await pool.connect();
  const schema = `gf_records_test_${process.pid}_${Date.now()}`;
  try {
    await client.query(`CREATE SCHEMA ${schema}`);
    await client.query(`SET search_path TO ${schema}`);
    await client.query(`
      CREATE TABLE player_characters (id integer PRIMARY KEY, given_name text NOT NULL, deleted_time integer NOT NULL DEFAULT 0,
        privilege integer NOT NULL DEFAULT 0);
      CREATE TABLE battlefield_career (player_id integer, player_name text, player_class integer,
        hight_kill integer, hight_damage bigint, hight_altar_damage bigint, hight_cure bigint, hight_score integer);
    `);
    await client.query(seed);
    await run(client);
  } finally {
    await client.query(`DROP SCHEMA IF EXISTS ${schema} CASCADE`);
    client.release();
    await pool.end();
  }
}

async function records(client: pg.PoolClient) {
  return toRecordEntries((await client.query(BATTLEFIELD_RECORDS_SQL)).rows);
}

function holder(entries: ReturnType<typeof toRecordEntries>, category: string) {
  return entries.find((entry) => entry.category === category)?.holder ?? null;
}

test("recordes: detentor correto por categoria, com classe e valor numerico", async () => {
  await withGfSchema(`
    INSERT INTO player_characters VALUES (1, 'Aria', 0), (2, 'Brom', 0), (3, 'Cael', 0);
    INSERT INTO battlefield_career VALUES
      (1, 'Aria', 3, 42, 1500000, 90000, 0, 310),
      (2, 'Brom', 10, 17, 2750000, 15000, 880000, 290),
      (3, 'Cael', 23, 30, 900000, 120000, 120000, 455);
  `, async (client) => {
    const entries = await records(client);
    assert.deepEqual(entries.map((entry) => entry.category), ["kill", "damage", "altar_damage", "cure", "score"]);
    assert.deepEqual(holder(entries, "kill"), { playerName: "Aria", className: "Berserker", value: 42 });
    assert.deepEqual(holder(entries, "damage"), { playerName: "Brom", className: "Sacerdote", value: 2_750_000 });
    assert.deepEqual(holder(entries, "altar_damage"), { playerName: "Cael", className: "Arquimago", value: 120_000 });
    assert.deepEqual(holder(entries, "cure"), { playerName: "Brom", className: "Sacerdote", value: 880_000 });
    assert.deepEqual(holder(entries, "score"), { playerName: "Cael", className: "Arquimago", value: 455 });
  });
});

test("recordes: personagem deletado e ignorado", async () => {
  await withGfSchema(`
    INSERT INTO player_characters VALUES (1, 'Vivo', 0), (2, 'Deletado', 1700000000);
    INSERT INTO battlefield_career VALUES (1, 'Vivo', 1, 10, 10, 10, 10, 10), (2, 'Deletado', 1, 99, 99, 99, 99, 99);
  `, async (client) => {
    for (const entry of await records(client)) assert.equal(entry.holder?.playerName, "Vivo");
  });
});

test("recordes: join por id; nome duplicado ou desatualizado na arena nao interfere", async () => {
  await withGfSchema(`
    -- 'Gemeo' existe deletado (id 1) e ativo (id 2); a arena do id 2 ainda tem o nome antigo.
    INSERT INTO player_characters VALUES (1, 'Gemeo', 1700000000), (2, 'Gemeo', 0), (3, 'Outro', 0);
    INSERT INTO battlefield_career VALUES
      (1, 'Gemeo', 1, 500, 500, 500, 500, 500),
      (2, 'NomeAntigo', 2, 20, 20, 20, 20, 20),
      (3, 'Gemeo', 1, 5, 5, 5, 5, 5);
  `, async (client) => {
    assert.deepEqual(holder(await records(client), "kill"), { playerName: "Gemeo", className: "Guerreiro", value: 20 });
  });
});

test("recordes: valor zero ou nulo vira 'sem recorde'", async () => {
  await withGfSchema(`
    INSERT INTO player_characters VALUES (1, 'Aria', 0), (2, 'Brom', 0);
    INSERT INTO battlefield_career VALUES (1, 'Aria', 1, 7, 0, NULL, 0, 3), (2, 'Brom', 1, 0, NULL, 0, NULL, 0);
  `, async (client) => {
    const entries = await records(client);
    assert.equal(holder(entries, "kill")?.value, 7);
    assert.equal(holder(entries, "damage"), null);
    assert.equal(holder(entries, "altar_damage"), null);
    assert.equal(holder(entries, "cure"), null);
  });
});

test("recordes: empate fica com o menor player_id, independente da ordem de insercao", async () => {
  await withGfSchema(`
    INSERT INTO player_characters VALUES (9, 'Zeta', 0), (4, 'Delta', 0), (7, 'Eta', 0);
    INSERT INTO battlefield_career VALUES (9, 'Zeta', 1, 50, 1, 1, 1, 1), (7, 'Eta', 1, 50, 1, 1, 1, 1), (4, 'Delta', 1, 50, 1, 1, 1, 1);
  `, async (client) => {
    for (const entry of await records(client)) assert.equal(entry.holder?.playerName, "Delta");
  });
});

test("recordes: contas da equipe aparecem normalmente", async () => {
  await withGfSchema(`
    INSERT INTO player_characters VALUES (1, '[GS]Mestre', 0), (2, '[DEV]Ana', 0), (3, 'Jogador', 0);
    INSERT INTO battlefield_career VALUES
      (1, '[GS]Mestre', 1, 90, 1, 1, 1, 1), (2, '[DEV]Ana', 1, 1, 90, 1, 1, 1), (3, 'Jogador', 1, 1, 1, 1, 1, 1);
  `, async (client) => {
    const entries = await records(client);
    assert.equal(holder(entries, "kill")?.playerName, "[GS]Mestre");
    assert.equal(holder(entries, "damage")?.playerName, "[DEV]Ana");
  });
});

test("recordes: GM e ignorado mesmo com valor maior; privilege abaixo de GM conta", async () => {
  await withGfSchema(`
    INSERT INTO player_characters VALUES (1, 'SaveRo', 0, ${GM_PRIVILEGE_MIN}), (2, 'LoboMau', 0, 0), (3, '[GS]Mestre', 0, 1);
    INSERT INTO battlefield_career VALUES
      (1, 'SaveRo', 1, 999, 10600666, 999, 999, 999),
      (2, 'LoboMau', 1, 5, 383854, 5, 5, 5),
      (3, '[GS]Mestre', 1, 50, 1, 1, 1, 1);
  `, async (client) => {
    const entries = await records(client);
    assert.equal(holder(entries, "damage")?.playerName, "LoboMau");
    assert.equal(holder(entries, "damage")?.value, 383_854);
    assert.equal(holder(entries, "kill")?.playerName, "[GS]Mestre");
    for (const entry of entries) assert.notEqual(entry.holder?.playerName, "SaveRo");
  });
});

test("recordes: cache curto coalesce leituras concorrentes", async (t) => {
  const previous = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  t.after(() => { env.GAME_DELIVERY_ENABLED = previous; rankingRecordsService.clearCache(); mock.restoreAll(); });
  rankingRecordsService.clearCache();
  mock.method(gfDatabaseService, "isConfigured", () => true);
  const read = mock.method(gfDatabaseService, "getBattlefieldRecords", async () => [
    { category: "kill", character_id: 1, player_name: "Aria", player_class: 1, value: "12" }
  ]);
  const [first, second] = await Promise.all([rankingRecordsService.getRecords(), rankingRecordsService.getRecords()]);
  await rankingRecordsService.getRecords();
  assert.equal(read.mock.callCount(), 1);
  assert.equal(first, second);
  assert.deepEqual(first[0]?.holder, { playerName: "Aria", className: "Lutador", value: 12 });
});
