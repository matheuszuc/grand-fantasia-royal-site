import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { arenaWinsService } from "./arena-wins.service.js";
import { ARENA_WIN_BLOCK_XP } from "./battle-pass.logic.js";
import { battlePassService } from "./battle-pass.service.js";

const USER_A = "00000000-0000-0000-0000-000000000001";
const LOGIN_A = "playerA";
const CHAR_A1 = "PlayerAChar1";
const CHAR_A2 = "PlayerAChar2";
const CHAR_IDS: Record<string, number> = { [CHAR_A1]: 200000101, [CHAR_A2]: 200000102 };

// Prisma Client v6 model delegates (prisma.arenaWinBaseline, prisma.gameAccount, etc.)
// are lazily-bound Proxies, not plain data properties: node:test's mock.method()
// reads Object.getOwnPropertyDescriptor() and fails with "methodName must be a
// method. Received undefined" against them, even though `typeof x.upsert` is
// "function" (confirmed: descriptor.value is always undefined). Direct property
// assignment works (the descriptor is configurable/writable), so every Prisma
// delegate call in this file is stubbed that way instead of via mock.method.
function stubPrismaMethod<T extends object, K extends keyof T>(target: T, method: K, impl: T[K]) {
  const original = target[method];
  target[method] = impl;
  return () => {
    target[method] = original;
  };
}

// In-memory ArenaWinBaseline store para simular o Prisma sem tocar o banco real.
type BaselineRow = {
  id: string;
  userId: string;
  year: number;
  month: number;
  baselineWinCount: number;
  blocksGranted: number;
  lastCheckedWinCount: number | null;
  createdAt: Date;
  updatedAt: Date;
};

function baselineStore() {
  const rows: BaselineRow[] = [];

  const restoreUpsert = stubPrismaMethod(prisma.arenaWinBaseline, "upsert", (async (args: any) => {
    const { userId, year, month } = args.where.userId_year_month;
    const existing = rows.find((row) => row.userId === userId && row.year === year && row.month === month);
    if (existing) return existing;
    const created: BaselineRow = {
      id: `id-${rows.length + 1}`,
      userId,
      year,
      month,
      baselineWinCount: args.create.baselineWinCount,
      blocksGranted: 0,
      lastCheckedWinCount: args.create.lastCheckedWinCount ?? null,
      createdAt: new Date(),
      updatedAt: new Date()
    };
    rows.push(created);
    return created;
  }) as typeof prisma.arenaWinBaseline.upsert);

  const restoreUpdate = stubPrismaMethod(prisma.arenaWinBaseline, "update", (async (args: any) => {
    const row = rows.find((entry) => entry.id === args.where.id);
    if (!row) throw new Error(`baseline row ${args.where.id} not found`);
    Object.assign(row, args.data);
    row.updatedAt = new Date(row.createdAt.getTime() + 5000);
    return row;
  }) as typeof prisma.arenaWinBaseline.update);

  // A escrita final de blocksGranted usa updateMany com concorrencia otimista
  // (WHERE blocksGranted = <valor lido>), para que duas execucoes sobrepostas do
  // cron nao sobrescrevam o contador uma da outra. O stub replica esse WHERE.
  const restoreUpdateMany = stubPrismaMethod(prisma.arenaWinBaseline, "updateMany", (async (args: any) => {
    const row = rows.find((entry) => entry.id === args.where.id);
    if (!row) return { count: 0 };
    if (
      args.where.blocksGranted !== undefined &&
      row.blocksGranted !== args.where.blocksGranted
    ) {
      return { count: 0 };
    }
    Object.assign(row, args.data);
    row.updatedAt = new Date(row.createdAt.getTime() + 5000);
    return { count: 1 };
  }) as typeof prisma.arenaWinBaseline.updateMany);

  const restoreUpdateAll = () => {
    restoreUpdate();
    restoreUpdateMany();
  };

  return { rows, restoreUpsert, restoreUpdate: restoreUpdateAll };
}

// Stub padrao: uma conta linkada, dois personagens no gf_gs. Returns restore fns
// for every stubbed method (Prisma delegate methods use stubPrismaMethod;
// gfDatabaseService methods are plain class methods so mock.method works on them).
// extraCareerRows: linhas de battlefield_career de personagens de OUTRAS contas (ex.:
// linha com nome desatualizado de um personagem renomeado/deletado).
function stubGameData(charWins: Record<string, number>, extraCareerRows: Array<{ player_id: number; player_name: string; win_count: number }> = []) {
  const restoreIsConfigured = stubPrismaLikeMethod(gfDatabaseService, "isConfigured", () => true);
  const restoreFindMany = stubPrismaMethod(prisma.gameAccount, "findMany", (async () => [
    { userId: USER_A, gameLogin: LOGIN_A }
  ]) as typeof prisma.gameAccount.findMany);
  const restoreCharacters = stubPrismaLikeMethod(gfDatabaseService, "getCharacterIdsByAccountLogins", async () => [
    { id: CHAR_IDS[CHAR_A1]!, account_name: LOGIN_A, given_name: CHAR_A1 },
    { id: CHAR_IDS[CHAR_A2]!, account_name: LOGIN_A, given_name: CHAR_A2 }
  ]);
  const restoreCareer = stubPrismaLikeMethod(gfDatabaseService, "getAllBattlefieldCareer", async () =>
    [...Object.entries(charWins).map(([player_name, win_count]) => ({ player_id: CHAR_IDS[player_name]!, player_name, win_count })), ...extraCareerRows].map((row) => ({
      ...row,
      player_class: 0,
      join_count: 0,
      lose_count: 0,
      mvp_count: 0
    }))
  );

  return () => {
    restoreIsConfigured();
    restoreFindMany();
    restoreCharacters();
    restoreCareer();
  };
}

// gfDatabaseService methods are plain instance methods (not Prisma Proxy delegates),
// so they COULD use mock.method — but we use the same manual stub style here for
// consistency and to avoid relying on mock.restoreAll() ordering across helpers.
function stubPrismaLikeMethod<T extends object, K extends keyof T>(target: T, method: K, impl: T[K]) {
  return stubPrismaMethod(target, method, impl);
}

function stubBattlePassGrant() {
  let callCount = 0;
  const restore = stubPrismaMethod(battlePassService, "grantBattlePassXp", (async () => {
    callCount += 1;
    return { grantedXp: ARENA_WIN_BLOCK_XP, duplicate: false, status: {} as never };
  }) as typeof battlePassService.grantBattlePassXp);
  return { restore, callCount: () => callCount };
}

test("arena wins: primeira execucao cria baseline sem conceder blocos", async () => {
  const { rows, restoreUpsert, restoreUpdate } = baselineStore();
  const restoreGameData = stubGameData({ [CHAR_A1]: 7, [CHAR_A2]: 3 });
  const grant = stubBattlePassGrant();
  try {
    const summary = await arenaWinsService.runCheck(new Date("2026-07-15T12:00:00Z"));
    assert.equal(summary.usersChecked, 1);
    assert.equal(summary.baselinesCreated, 1);
    assert.equal(summary.blocksGranted, 0);
    assert.equal(grant.callCount(), 0);
    assert.equal(rows.length, 1);
    assert.equal(rows[0]!.baselineWinCount, 10);
    assert.equal(rows[0]!.blocksGranted, 0);
  } finally {
    restoreGameData();
    grant.restore();
    restoreUpsert();
    restoreUpdate();
  }
});

test("arena wins: concede blocos a cada N vitorias novas no mesmo mes", async () => {
  const { rows, restoreUpsert, restoreUpdate } = baselineStore();
  // Baseline: 10 vitorias. Execucao seguinte: 22 vitorias (12 novas -> 2 blocos, N=5).
  let restoreGameData = stubGameData({ [CHAR_A1]: 7, [CHAR_A2]: 3 });
  let grant = stubBattlePassGrant();
  const now = new Date("2026-07-15T12:00:00Z");
  try {
    await arenaWinsService.runCheck(now);
    assert.equal(rows[0]!.blocksGranted, 0);
  } finally {
    restoreGameData();
    grant.restore();
  }

  // Simula 12 vitorias novas (reaproveita o mesmo array `rows`, sem recriar o baseline).
  restoreGameData = stubGameData({ [CHAR_A1]: 15, [CHAR_A2]: 7 });
  grant = stubBattlePassGrant();
  try {
    const summary = await arenaWinsService.runCheck(now);
    assert.equal(summary.blocksGranted, 2);
    assert.equal(grant.callCount(), 2);
    assert.equal(rows[0]!.blocksGranted, 2);
  } finally {
    restoreGameData();
    grant.restore();
    restoreUpsert();
    restoreUpdate();
  }
});

test("arena wins: virada de mes cria novo baseline", async () => {
  const { rows, restoreUpsert, restoreUpdate } = baselineStore();
  const restoreGameData = stubGameData({ [CHAR_A1]: 20, [CHAR_A2]: 5 });
  const grant = stubBattlePassGrant();
  try {
    await arenaWinsService.runCheck(new Date("2026-07-31T23:00:00Z"));
    await arenaWinsService.runCheck(new Date("2026-08-01T12:00:00Z"));
    assert.equal(rows.length, 2);
    assert.equal(rows[1]!.month, 8);
    assert.equal(rows[1]!.baselineWinCount, 25);
    assert.equal(rows[1]!.blocksGranted, 0);
  } finally {
    restoreGameData();
    grant.restore();
    restoreUpsert();
    restoreUpdate();
  }
});

test("arena wins: win_count < baseline nao gera negativo nem erro", async () => {
  const { rows, restoreUpsert, restoreUpdate } = baselineStore();
  let restoreGameData = stubGameData({ [CHAR_A1]: 50, [CHAR_A2]: 50 });
  let grant = stubBattlePassGrant();
  const now = new Date("2026-07-15T12:00:00Z");
  try {
    await arenaWinsService.runCheck(now);
    assert.equal(rows[0]!.baselineWinCount, 100);
  } finally {
    restoreGameData();
    grant.restore();
  }

  // Simula reset administrativo: win_count cai para 10.
  restoreGameData = stubGameData({ [CHAR_A1]: 5, [CHAR_A2]: 5 });
  grant = stubBattlePassGrant();
  try {
    const summary = await arenaWinsService.runCheck(now);
    assert.equal(summary.usersWithReset, 1);
    assert.equal(summary.blocksGranted, 0);
    assert.equal(grant.callCount(), 0);
    assert.equal(rows[0]!.blocksGranted, 0);
  } finally {
    restoreGameData();
    grant.restore();
    restoreUpsert();
    restoreUpdate();
  }
});


test("arena wins: soma vitorias por player_id e ignora linha de outro personagem com o mesmo nome", async () => {
  const { rows, restoreUpsert, restoreUpdate } = baselineStore();
  // Linha de battlefield_career com nome desatualizado (personagem renomeado/deletado
  // de outra conta) com o MESMO nome de CHAR_A1. Pelo nome, sobrescreveria as 7 vitorias.
  const restoreGameData = stubGameData({ [CHAR_A1]: 7, [CHAR_A2]: 3 }, [{ player_id: 200000999, player_name: CHAR_A1, win_count: 500 }]);
  const grant = stubBattlePassGrant();
  try {
    await arenaWinsService.runCheck(new Date("2026-07-15T12:00:00Z"));
    assert.equal(rows[0]!.baselineWinCount, 10);
  } finally {
    restoreGameData();
    grant.restore();
    restoreUpsert();
    restoreUpdate();
  }
});
