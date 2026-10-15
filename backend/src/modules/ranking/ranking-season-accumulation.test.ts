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

// Personagem renomeado: a linha de battlefield_career ainda tem o nome antigo.
function renamed(row: ActiveRankingCharacterRow): ActiveRankingCharacterRow {
  return { ...row, arena_name_mismatch: true };
}

const REANCHOR_KEY = "ranking-battlefield-id-join-reanchor";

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
    winCount: 0, loseCount: 0, mvpCount: 0, quitCount: 0, joinCount: 0, carriedJoinCount: 0, lastSeenJoinCount: null,
    carriedWinCount: 0, carriedLoseCount: 0, carriedMvpCount: 0, carriedQuitCount: 0,
    lastSeenWinCount: null, lastSeenLoseCount: null, lastSeenMvpCount: null, lastSeenQuitCount: null
  };
  const markers = new Map<string, unknown>();
  const tx = {
    $queryRaw: async () => [{ acquired: true }],
    dataMigrationMarker: {
      findUnique: async ({ where }: { where: { key: string } }) => markers.has(where.key) ? { key: where.key, details: markers.get(where.key) } : null,
      create: async ({ data }: { data: { key: string; details: unknown } }) => {
        if (markers.has(data.key)) throw new Error("unique violation");
        markers.set(data.key, data.details); return data;
      }
    },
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
    rows, history, markers,
    async ranking() { return rankingSeasonService.getRanking(undefined, { database: tx as never }); },
    setGf(next: ActiveRankingCharacterRow[]) { gf = next; },
    async points() {
      const ranking = await rankingSeasonService.getRanking(undefined, { database: tx as never });
      return Object.fromEntries(ranking.map((entry) => [entry.playerName, entry.points]));
    },
    async entry(name: string) {
      return (await rankingSeasonService.getRanking(undefined, { database: tx as never })).find((entry) => entry.playerName === name);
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

test("arena em andamento (join+1 sem win/lose) seguida de vitoria nao dispara reset", async () => {
  const db = setup([legacy(1, 10)]);
  try {
    db.setGf([char(1, "Alpha", 13, 1, 0, 14)]);
    await rankingSeasonService.observeArenaCounters();
    db.setGf([char(1, "Alpha", 13, 1, 0, 15)]); // entrou na arena: quit derivado sobe 1
    assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 0);
    db.setGf([char(1, "Alpha", 14, 1, 0, 15)]); // venceu: quit derivado volta
    assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 0);
    assert.equal((await db.points()).Alpha, 4 * 2 - 3);
    const row = db.rows.get(1)!;
    assert.deepEqual([row.carriedJoinCount, row.carriedWinCount, row.carriedQuitCount], [0, 0, 0]);
    assert.equal(row.winCount, 10, "base nao pode ser zerada");
  } finally { db.restore(); }
});

test("reset real (join/win/lose caem) dispara e preserva os pontos", async () => {
  const db = setup([legacy(1, 10)]);
  try {
    db.setGf([char(1, "Alpha", 14, 1, 2, 16)]); // season: 4V 1D 2MVP 1 quit = 8-3+2-3
    await rankingSeasonService.observeArenaCounters();
    db.setGf([char(1, "Alpha", 0, 0, 0, 0)]);
    assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 1);
    assert.equal((await db.points()).Alpha, 4);
    db.setGf([char(1, "Alpha", 1, 0, 0, 2)]); // 1V e 1 quit depois do zeramento
    await rankingSeasonService.observeArenaCounters();
    assert.equal((await db.entry("Alpha"))?.quitCount, 2);
    assert.equal((await db.points()).Alpha, 4 + 2 - 3);
  } finally { db.restore(); }
});

test("caso 200000113: base zerada, arenas em andamento nao geram carried falso", async () => {
  const id = 200000113;
  const db = setup([{ ...legacy(id, 0), lastSeenWinCount: 0, lastSeenLoseCount: 0, lastSeenMvpCount: 0, lastSeenQuitCount: 0 }]);
  try {
    let win = 0; let lose = 0; let mvp = 0;
    for (let match = 1; match <= 27; match++) {
      db.setGf([char(id, "oMaisBala", win, lose, mvp, match)]); // arena em andamento
      assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 0);
      if (match === 5) lose++; else win++;
      if (mvp < 20 && match % 4 !== 0) mvp++;
      db.setGf([char(id, "oMaisBala", win, lose, mvp, match)]);
      assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 0);
    }
    assert.deepEqual([win, lose, mvp], [26, 1, 20]);
    const entry = await db.entry("oMaisBala");
    assert.deepEqual([entry?.winCount, entry?.loseCount, entry?.mvpCount, entry?.quitCount], [26, 1, 20, 0]);
    assert.equal(entry?.points, 26 * 2 - 3 + 20);
    const row = db.rows.get(id)!;
    assert.deepEqual([row.carriedWinCount, row.carriedQuitCount, row.carriedJoinCount], [0, 0, 0]);
  } finally { db.restore(); }
});

test("leitura publica tambem ignora a queda de quit derivado", () => {
  const baseline = { characterId: 1, winCount: 0, loseCount: 0, mvpCount: 0, quitCount: 0, joinCount: 0,
    lastSeenJoinCount: 1, lastSeenWinCount: 0, lastSeenLoseCount: 0, lastSeenMvpCount: 0, lastSeenQuitCount: 1 };
  const { entries, reanchorCharacterIds } = computeSeasonEntries([char(1, "Alpha", 1, 0, 0, 1)], [baseline]);
  assert.deepEqual(reanchorCharacterIds, []);
  assert.equal(entries[0]!.points, 2);
});

test("cron nao registra reset automatico, apenas foto de domingo e leitura periodica", () => {
  const source = readFileSync(new URL("./ranking-cron.service.ts", import.meta.url), "utf8");
  assert.doesNotMatch(source, /resetRankingSeason|resetRankingBaseline|RESET_CRON/);
  assert.match(source, /observeArenaCounters/);
});

test("join do Ranking Royal com battlefield_career e por id, nunca por nome", () => {
  const source = readFileSync(new URL("../game-delivery/gf-database.service.ts", import.meta.url), "utf8");
  assert.match(source, /LEFT JOIN battlefield_career bc ON bc\.player_id = pc\.id/);
  assert.doesNotMatch(source, /bc\.player_name\s*=\s*pc\.given_name/);
});

test("dois personagens com o mesmo nome mantem cada um o proprio historico, sem reset falso", async () => {
  const db = setup();
  try {
    for (let read = 0; read < 6; read++) {
      db.setGf([char(500, "Gemeo", 10, 2, 3), char(501, "Gemeo", 1)]);
      assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 0);
    }
    assert.deepEqual([db.rows.get(500)!.lastSeenWinCount, db.rows.get(500)!.carriedWinCount], [10, 0]);
    assert.deepEqual([db.rows.get(501)!.lastSeenWinCount, db.rows.get(501)!.carriedWinCount], [1, 0]);
    const ranking = await db.ranking();
    const byId = Object.fromEntries(ranking.map((entry) => [entry.characterId, entry]));
    assert.deepEqual([byId[500]!.winCount, byId[500]!.points], [10, 10 * 2 - 2 * 3 + 3]);
    assert.deepEqual([byId[501]!.winCount, byId[501]!.points], [1, 2]);
  } finally { db.restore(); }
});

test("caso ShieldHero 200000070 (0 arenas) e 200000235 (1 vitoria): leituras repetidas nao inflam", async () => {
  const db = setup();
  try {
    for (let read = 0; read < 10; read++) {
      db.setGf([char(200000070, "ShieldHero", 0), char(200000235, "ShieldHero", 1)]);
      assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 0);
    }
    const ranking = await db.ranking();
    const byId = Object.fromEntries(ranking.map((entry) => [entry.characterId, entry]));
    assert.deepEqual([byId[200000070]!.winCount, byId[200000070]!.points], [0, 0]);
    assert.deepEqual([byId[200000235]!.winCount, byId[200000235]!.points], [1, 2]);
    assert.equal(db.rows.get(200000235)!.carriedWinCount, 0);
  } finally { db.restore(); }
});

test("duas linhas de arena para o mesmo character_id na mesma leitura: sem reset e com aviso", async (t) => {
  const db = setup();
  const warn = t.mock.method(console, "warn", () => {});
  try {
    db.setGf([char(200000235, "ShieldHero", 1)]);
    await rankingSeasonService.observeArenaCounters();
    // Formato do bug antigo: o join por nome trazia a linha do 200000070 (0 arenas) junto.
    for (let read = 0; read < 5; read++) {
      db.setGf([char(200000235, "ShieldHero", 0), char(200000235, "ShieldHero", 1)]);
      assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 0);
      db.setGf([char(200000235, "ShieldHero", 1), char(200000235, "ShieldHero", 0)]);
      assert.equal((await rankingSeasonService.observeArenaCounters())?.resets, 0);
    }
    const row = db.rows.get(200000235)!;
    assert.deepEqual([row.carriedWinCount, row.lastSeenWinCount], [0, 1]);
    assert.ok(warn.mock.calls.some((call) => String(call.arguments[0]).includes("mesmo personagem")));
    const { entries, reanchorCharacterIds } = computeSeasonEntries([char(200000235, "ShieldHero", 0), char(200000235, "ShieldHero", 1)], [row as never]);
    assert.deepEqual(reanchorCharacterIds, []);
    assert.equal(entries.length, 1);
    assert.deepEqual([entries[0]!.winCount, entries[0]!.points], [1, 2]);
  } finally { db.restore(); }
});

test("reancoragem unica: renomeado com carreira > 0 entra com 0 pontos; quem ja casava nao muda", async (t) => {
  const warn = t.mock.method(console, "warn", () => {});
  const seasonStartedAt = new Date("2026-10-01T03:00:00Z");
  // Estado antes do deploy (join por nome): o renomeado so foi visto com zeros; Alpha casava.
  const zeroSeen = { winCount: 0, loseCount: 0, mvpCount: 0, quitCount: 0, joinCount: 0, lastSeenJoinCount: 0, lastSeenWinCount: 0, lastSeenLoseCount: 0, lastSeenMvpCount: 0, lastSeenQuitCount: 0 };
  const db = setup([
    { characterId: 200000091, seasonStartedAt, ...zeroSeen },
    { characterId: 1, seasonStartedAt, winCount: 10, loseCount: 0, mvpCount: 0, quitCount: 0, joinCount: 10, lastSeenJoinCount: 14, lastSeenWinCount: 14, lastSeenLoseCount: 0, lastSeenMvpCount: 0, lastSeenQuitCount: 0, carriedWinCount: 3, carriedJoinCount: 3 }
  ]);
  try {
    const gf = [renamed(char(200000091, "[GS]BigTasty", 120, 30, 40, 160)), char(1, "Alpha", 14), renamed(char(200000500, "SemArena", 0))];
    db.setGf(gf);
    // Leitura publica antes do primeiro ciclo: ja exibe o renomeado com 0.
    const before = Object.fromEntries((await db.ranking()).map((entry) => [entry.characterId, entry.points]));
    assert.equal(before[200000091], 0);
    assert.equal(before[1], (4 + 3) * 2);
    const alphaBefore = { ...db.rows.get(1)! };

    const first = await rankingSeasonService.observeArenaCounters();
    assert.equal(first?.reanchored, 1);
    assert.equal(first?.resets, 0);
    const bigTasty = db.rows.get(200000091)!;
    assert.deepEqual([bigTasty.winCount, bigTasty.loseCount, bigTasty.mvpCount, bigTasty.joinCount], [120, 30, 40, 160]);
    assert.deepEqual([bigTasty.carriedWinCount, bigTasty.lastSeenWinCount], [0, 120]);
    assert.deepEqual(
      { ...db.rows.get(1)!, lastSeenAt: undefined, updatedAt: undefined },
      { ...alphaBefore, lastSeenAt: undefined, updatedAt: undefined }
    );
    assert.deepEqual((db.markers.get(REANCHOR_KEY) as Array<{ characterId: number; playerName: string }>).map((entry) => [entry.characterId, entry.playerName]), [[200000091, "[GS]BigTasty"]]);
    assert.ok(warn.mock.calls.some((call) => String(call.arguments[0]).includes("reancoragem")));
    const after = Object.fromEntries((await db.ranking()).map((entry) => [entry.characterId, entry.points]));
    assert.deepEqual([after[200000091], after[1]], [0, (4 + 3) * 2]);

    // Idempotente: segunda leitura nao muda nada.
    const snapshot = JSON.stringify([...db.rows.entries()]);
    const second = await rankingSeasonService.observeArenaCounters();
    assert.equal(second?.reanchored, 0);
    assert.equal(JSON.stringify([...db.rows.entries()]), snapshot);

    // Depois da reancoragem, o renomeado pontua normalmente a partir do deploy, e um
    // renomeado que comeca a jogar agora (SemArena) nao e reancorado.
    db.setGf([renamed(char(200000091, "[GS]BigTasty", 121, 30, 40, 161)), char(1, "Alpha", 14), renamed(char(200000500, "SemArena", 2))]);
    assert.equal((await rankingSeasonService.observeArenaCounters())?.reanchored, 0);
    const later = Object.fromEntries((await db.ranking()).map((entry) => [entry.characterId, entry.points]));
    assert.deepEqual([later[200000091], later[200000500]], [2, 4]);
  } finally { db.restore(); }
});

test("reancoragem nao toca o ShieldHero 200000235 (nome casa; carried sera zerado manualmente)", async (t) => {
  t.mock.method(console, "warn", () => {});
  const seasonStartedAt = new Date("2026-10-01T03:00:00Z");
  const db = setup([{ characterId: 200000235, seasonStartedAt, winCount: 0, loseCount: 0, mvpCount: 0, quitCount: 0, joinCount: 0,
    lastSeenJoinCount: 0, lastSeenWinCount: 0, lastSeenLoseCount: 0, lastSeenMvpCount: 0, lastSeenQuitCount: 0, carriedWinCount: 106, carriedJoinCount: 106 }]);
  try {
    const before = { ...db.rows.get(200000235)! };
    db.setGf([char(200000235, "ShieldHero", 1)]);
    const result = await rankingSeasonService.observeArenaCounters();
    assert.equal(result?.reanchored, 0);
    const row = db.rows.get(200000235)!;
    assert.deepEqual([row.winCount, row.carriedWinCount], [before.winCount, before.carriedWinCount]);
    // Mesmo se o flag de renomeado viesse true, carried > 0 indica observacao real.
    const { findRenamedCharactersToReanchor } = await import("./ranking-season.js");
    assert.deepEqual(findRenamedCharactersToReanchor([renamed(char(200000235, "ShieldHero", 1))], [before as never]), []);
  } finally { db.restore(); }
});
