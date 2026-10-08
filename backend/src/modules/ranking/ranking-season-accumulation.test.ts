import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test, { mock } from "node:test";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gfDatabaseService, type ActiveRankingCharacterRow } from "../game-delivery/gf-database.service.js";
import { computeSeasonEntries } from "./ranking-season.js";
import { rankingSeasonService } from "./ranking-season.service.js";

type Row = Record<string, unknown> & { characterId: number; seasonStartedAt: Date };

function char(id: number, name: string, win: number, lose = 0, mvp = 0, join = win + lose): ActiveRankingCharacterRow {
  return { character_id: id, player_name: name, player_class: 1, join_count: join, win_count: win, lose_count: lose, mvp_count: mvp };
}

// Banco do site em memoria. O GF DB e mockado apenas com leitura.
function setup(initialRows: Row[] = []) {
  const rows = new Map<number, Row>(initialRows.map((row) => [row.characterId, { ...row }]));
  const history: Array<Record<string, unknown>> = [];
  let gf: ActiveRankingCharacterRow[] = [];
  const previousEnabled = env.GAME_DELIVERY_ENABLED;
  env.GAME_DELIVERY_ENABLED = true;
  mock.method(gfDatabaseService, "isConfigured", () => true);
  mock.method(gfDatabaseService, "getActiveRankingCharacters", async () => gf.map((row) => ({ ...row })));
  const defaults = {
    winCount: 0, loseCount: 0, mvpCount: 0, quitCount: 0,
    carriedWinCount: 0, carriedLoseCount: 0, carriedMvpCount: 0, carriedQuitCount: 0,
    lastSeenWinCount: null, lastSeenLoseCount: null, lastSeenMvpCount: null, lastSeenQuitCount: null
  };
  const tx = {
    $queryRaw: async () => [{ acquired: true }],
    rankingSeasonBaseline: {
      findMany: async (args?: { where?: { characterId?: { in: number[] } } }) => {
        const ids = args?.where?.characterId?.in;
        return [...rows.values()].filter((row) => !ids || ids.includes(row.characterId)).map((row) => ({ ...row }));
      },
      findFirst: async () => [...rows.values()].sort((a, b) => b.seasonStartedAt.getTime() - a.seasonStartedAt.getTime())[0] ?? null,
      create: async ({ data }: { data: Row }) => { rows.set(data.characterId, { ...defaults, ...data }); return data; },
      update: async ({ where, data }: { where: { characterId: number }; data: Record<string, unknown> }) => {
        rows.set(where.characterId, { ...rows.get(where.characterId)!, ...data }); return data;
      },
      updateMany: async ({ data }: { data: Record<string, unknown> }) => {
        for (const [id, row] of rows) rows.set(id, { ...row, ...data });
        return { count: rows.size };
      },
      upsert: async ({ where, create, update }: { where: { characterId: number }; create: Row; update: Record<string, unknown> }) => {
        const existing = rows.get(where.characterId);
        rows.set(where.characterId, existing ? { ...existing, ...update } : { ...defaults, ...create });
        return {};
      }
    },
    rankingSeasonHistory: {
      findFirst: async () => history.at(-1) ?? null,
      create: async ({ data }: { data: Record<string, unknown> }) => {
        const saved = { ...data, savedAt: data.periodEnd }; history.push(saved); return saved;
      }
    }
  };
  const originalTransaction = prisma.$transaction;
  const originalBaseline = prisma.rankingSeasonBaseline;
  (prisma as unknown as { $transaction: unknown }).$transaction = async (fn: (client: unknown) => unknown) => fn(tx);
  Object.defineProperty(prisma, "rankingSeasonBaseline", { value: tx.rankingSeasonBaseline, configurable: true });
  return {
    rows, history,
    setGf(next: ActiveRankingCharacterRow[]) { gf = next; },
    async points() {
      const ranking = await rankingSeasonService.getRanking(undefined, { database: tx as never });
      return Object.fromEntries(ranking.map((entry) => [entry.playerName, entry.points]));
    },
    restore() {
      env.GAME_DELIVERY_ENABLED = previousEnabled;
      (prisma as unknown as { $transaction: unknown }).$transaction = originalTransaction;
      Object.defineProperty(prisma, "rankingSeasonBaseline", { value: originalBaseline, configurable: true });
      mock.restoreAll();
    }
  };
}

const start = new Date("2026-10-01T03:00:00Z");
const legacy = (id: number, win: number): Row => ({
  characterId: id, winCount: win, loseCount: 0, mvpCount: 0, quitCount: 0, seasonStartedAt: start,
  carriedWinCount: 0, carriedLoseCount: 0, carriedMvpCount: 0, carriedQuitCount: 0,
  lastSeenWinCount: null, lastSeenLoseCount: null, lastSeenMvpCount: null, lastSeenQuitCount: null
});

test("inicializacao apos o deploy preenche lastSeen sem alterar a pontuacao", async () => {
  // Bravo ja tinha zerado no jogo antes do deploy (atual < baseline): modelo antigo mostrava o atual.
  const db = setup([legacy(1, 10), legacy(2, 8)]);
  try {
    db.setGf([char(1, "Alpha", 15, 1), char(2, "Bravo", 3), char(3, "Novo", 4)]);
    const before = await db.points();
    const result = await rankingSeasonService.observeArenaCounters({ now: new Date("2026-10-08T12:00:00Z") });
    assert.equal(result?.initialized, 2);
    assert.equal(result?.created, 1);
    assert.deepEqual(await db.points(), before);
    assert.equal(db.rows.get(1)!.lastSeenWinCount, 15);
  } finally { db.restore(); }
});

test("zeramento da arena do jogo nao zera o Hall da Fama", async () => {
  const db = setup([legacy(1, 10)]);
  try {
    db.setGf([char(1, "Alpha", 14, 1)]);
    await rankingSeasonService.observeArenaCounters();
    const beforeReset = (await db.points()).Alpha; // 4*2 - 3 = 5
    assert.equal(beforeReset, 5);
    db.setGf([char(1, "Alpha", 0)]); // arena zerou
    assert.equal((await db.points()).Alpha, 5, "leitura publica ja preserva antes da observacao");
    const result = await rankingSeasonService.observeArenaCounters();
    assert.equal(result?.resets, 1);
    assert.equal((await db.points()).Alpha, 5);
    db.setGf([char(1, "Alpha", 2)]); // continua jogando apos o zeramento
    await rankingSeasonService.observeArenaCounters();
    assert.equal((await db.points()).Alpha, 9);
  } finally { db.restore(); }
});

test("jogador novo conta a carreira e tambem acumula entre zeramentos", async () => {
  const db = setup();
  try {
    db.setGf([char(7, "Novo", 3)]);
    assert.equal((await db.points()).Novo, 6);
    await rankingSeasonService.observeArenaCounters();
    db.setGf([char(7, "Novo", 1)]);
    await rankingSeasonService.observeArenaCounters();
    assert.equal((await db.points()).Novo, 8);
  } finally { db.restore(); }
});

test("jogador renomeado (contadores somem na juncao por nome) mantem os pontos pelo id", async () => {
  const db = setup([legacy(1, 10)]);
  try {
    db.setGf([char(1, "Antigo", 13)]);
    await rankingSeasonService.observeArenaCounters();
    db.setGf([char(1, "NomeNovo", 0)]);
    await rankingSeasonService.observeArenaCounters();
    assert.deepEqual(await db.points(), { NomeNovo: 6 });
  } finally { db.restore(); }
});

test("personagem excluido some do ranking mas os pontos guardados ficam no banco do site", async () => {
  const db = setup([legacy(1, 10)]);
  try {
    db.setGf([char(1, "Alpha", 13)]);
    await rankingSeasonService.observeArenaCounters();
    db.setGf([char(1, "Alpha", 0)]);
    await rankingSeasonService.observeArenaCounters();
    db.setGf([]);
    await rankingSeasonService.observeArenaCounters();
    assert.deepEqual(await db.points(), {});
    assert.equal(db.rows.get(1)!.carriedWinCount, 3);
  } finally { db.restore(); }
});

test("reset manual arquiva a season e zera tudo, inclusive pontos guardados de excluidos", async () => {
  const db = setup([legacy(1, 10), legacy(2, 0)]);
  try {
    db.setGf([char(1, "Alpha", 13), char(2, "Bravo", 5)]);
    await rankingSeasonService.observeArenaCounters();
    db.setGf([char(1, "Alpha", 1), char(2, "Bravo", 5)]);
    await rankingSeasonService.observeArenaCounters();
    db.setGf([char(1, "Alpha", 1)]); // Bravo excluido com pontos guardados
    const now = new Date("2026-11-30T15:00:00Z");
    await rankingSeasonService.resetRankingSeason({ source: "manual", initiatedBy: "admin", now });
    assert.equal(db.history.length, 1);
    const archived = db.history[0]!.snapshot as Array<{ playerName: string; points: number }>;
    assert.deepEqual(archived.map(({ playerName, points }) => ({ playerName, points })), [{ playerName: "Alpha", points: 8 }]);
    assert.equal(db.history[0]!.initiatedBy, "admin");
    assert.deepEqual(await db.points(), { Alpha: 0 });
    for (const row of db.rows.values()) assert.equal(row.carriedWinCount, 0);
    db.setGf([char(2, "Bravo", 5)]); // excluido restaurado nao recupera pontos antigos
    assert.deepEqual(await db.points(), { Bravo: 0 });

    // Duplo clique: o segundo reset e recusado e nao arquiva novamente.
    await assert.rejects(() => rankingSeasonService.resetRankingSeason({ source: "manual", now: new Date(now.getTime() + 1000) }), /cinco minutos/);
    assert.equal(db.history.length, 1);
  } finally { db.restore(); }
});

test("formula de acumulo pura: zeramento sem observacao anterior equivale ao modelo antigo", () => {
  const { entries, reanchorCharacterIds } = computeSeasonEntries([char(1, "Alpha", 1)], [
    { characterId: 1, winCount: 5, loseCount: 1, mvpCount: 1, quitCount: 0, carriedWinCount: 2 }
  ]);
  assert.equal(entries[0]!.points, 6);
  assert.deepEqual(reanchorCharacterIds, [1]);
});

test("cron nao registra reset automatico, apenas foto de domingo e leitura periodica", () => {
  const source = readFileSync(new URL("./ranking-cron.service.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /resetRankingSeason|resetRankingBaseline|RESET_CRON/);
  assert.match(source, /observeArenaCounters/);
});
