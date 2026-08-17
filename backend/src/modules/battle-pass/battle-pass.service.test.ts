import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { battlePassService } from "./battle-pass.service.js";

const USER_ID = "00000000-0000-0000-0000-0000000000aa";
const SEASON_ID = "00000000-0000-0000-0000-0000000000bb";

// Prisma Client v6 model delegates sao Proxies lazily-bound, entao atribuicao
// direta de propriedade (nao mock.method) e o jeito que funciona para stub-and-
// restore neste codebase (ver mission-webhook.routes.test.ts / arena-wins.service.test.ts).
function stubPrismaMethod<T extends object, K extends keyof T>(target: T, method: K, impl: T[K]) {
  const original = target[method];
  target[method] = impl;
  return () => {
    target[method] = original;
  };
}

// Simula grantBattlePassXp/buildStatusTx contra um "banco" em memoria, sem tocar
// no Postgres real: stub de $transaction (roda a callback direto contra `prisma`,
// pulando a transacao real), $queryRaw (usado so para o FOR UPDATE lock) e dos
// delegates que a rotina de concessao de XP toca.
function stubBattlePassGrantDb(initialCurrentXp = 0) {
  const progress = {
    id: "progress-1",
    userId: USER_ID,
    seasonId: SEASON_ID,
    currentXp: initialCurrentXp,
    currentLevel: 1,
    startedAt: new Date()
  };
  const xpEvents: Array<{ seasonId: string; userId: string; source: string; sourceReference: string }> = [];

  const restoreTransaction = stubPrismaMethod(
    prisma,
    "$transaction",
    (async (fn: (tx: typeof prisma) => unknown) => fn(prisma)) as unknown as typeof prisma.$transaction
  );
  const restoreQueryRaw = stubPrismaMethod(
    prisma,
    "$queryRaw",
    (async () => []) as unknown as typeof prisma.$queryRaw
  );
  const restoreUser = stubPrismaMethod(
    prisma.user,
    "findUnique",
    (async () => ({ discordUserId: "123456789012345678" })) as unknown as typeof prisma.user.findUnique
  );
  const restoreSeasonUpsert = stubPrismaMethod(
    prisma.battlePassSeason,
    "upsert",
    (async () => ({
      id: SEASON_ID,
      year: 2026,
      month: 8,
      startsAt: new Date("2026-08-01T00:00:00-03:00"),
      endsAt: new Date("2026-09-01T00:00:00-03:00")
    })) as unknown as typeof prisma.battlePassSeason.upsert
  );
  const restoreProgressFindUnique = stubPrismaMethod(
    prisma.battlePassProgress,
    "findUnique",
    (async () => ({ ...progress })) as unknown as typeof prisma.battlePassProgress.findUnique
  );
  const restoreProgressFindUniqueOrThrow = stubPrismaMethod(
    prisma.battlePassProgress,
    "findUniqueOrThrow",
    (async () => ({ ...progress })) as unknown as typeof prisma.battlePassProgress.findUniqueOrThrow
  );
  const restoreProgressUpdate = stubPrismaMethod(
    prisma.battlePassProgress,
    "update",
    (async (args: { data: Partial<typeof progress> }) => {
      Object.assign(progress, args.data);
      return { ...progress };
    }) as unknown as typeof prisma.battlePassProgress.update
  );
  const restoreEventFindUnique = stubPrismaMethod(
    prisma.battlePassXpEvent,
    "findUnique",
    (async (args: {
      where: { seasonId_userId_source_sourceReference: { seasonId: string; userId: string; source: string; sourceReference: string } };
    }) => {
      const key = args.where.seasonId_userId_source_sourceReference;
      const existing = xpEvents.find(
        (event) =>
          event.seasonId === key.seasonId && event.userId === key.userId &&
          event.source === key.source && event.sourceReference === key.sourceReference
      );
      return existing ?? null;
    }) as unknown as typeof prisma.battlePassXpEvent.findUnique
  );
  const restoreEventCreate = stubPrismaMethod(
    prisma.battlePassXpEvent,
    "create",
    (async (args: { data: { seasonId: string; userId: string; source: string; sourceReference: string } }) => {
      xpEvents.push({ ...args.data });
      return args.data as never;
    }) as unknown as typeof prisma.battlePassXpEvent.create
  );
  const restoreBuildStatusTx = stubPrismaMethod(
    battlePassService as unknown as Record<string, unknown>,
    "buildStatusTx",
    (async () => ({})) as never
  );

  return {
    progress,
    restore: () => {
      restoreTransaction();
      restoreQueryRaw();
      restoreUser();
      restoreSeasonUpsert();
      restoreProgressFindUnique();
      restoreProgressFindUniqueOrThrow();
      restoreProgressUpdate();
      restoreEventFindUnique();
      restoreEventCreate();
      restoreBuildStatusTx();
    }
  };
}

test("grantBattlePassXp: multiplas entregas validas no mesmo dia creditam XP alem do antigo teto diario (100)", async () => {
  const db = stubBattlePassGrantDb(0);
  try {
    // 5 entregas de 25 XP = 125 XP no mesmo dia, acima do antigo BATTLE_PASS_DAILY_XP_LIMIT=100.
    for (let i = 0; i < 5; i += 1) {
      const result = await battlePassService.grantQuestXpForCompletion(USER_ID, `mission:8011:acc:evt-${i}`, 25);
      assert.equal(result.duplicate, false);
      assert.equal(result.grantedXp, 25);
    }
    assert.equal(db.progress.currentXp, 125);
  } finally {
    db.restore();
  }
});

test("grantBattlePassXp: reenvio do mesmo evento continua sendo no-op (dedup preservada)", async () => {
  const db = stubBattlePassGrantDb(0);
  try {
    const first = await battlePassService.grantQuestXpForCompletion(USER_ID, "mission:8011:acc:evt-0", 25);
    const retry = await battlePassService.grantQuestXpForCompletion(USER_ID, "mission:8011:acc:evt-0", 25);
    assert.equal(first.duplicate, false);
    assert.equal(first.grantedXp, 25);
    assert.equal(retry.duplicate, true);
    assert.equal(retry.grantedXp, 0);
    assert.equal(db.progress.currentXp, 25);
  } finally {
    db.restore();
  }
});

test("grantBattlePassXp: ainda respeita o teto TOTAL da temporada (2500 XP / 25 niveis)", async () => {
  const db = stubBattlePassGrantDb(2490);
  try {
    const result = await battlePassService.grantQuestXpForCompletion(USER_ID, "mission:8011:acc:evt-final", 25);
    assert.equal(result.grantedXp, 10);
    assert.equal(db.progress.currentXp, 2500);
  } finally {
    db.restore();
  }
});

test("getStatus: temporada oculta retorna indisponibilidade sem consultar progresso ou catalogo", async () => {
  const restoreTransaction = stubPrismaMethod(
    prisma,
    "$transaction",
    (async (fn: (tx: typeof prisma) => unknown) => fn(prisma)) as unknown as typeof prisma.$transaction
  );
  const restoreSeasonUpsert = stubPrismaMethod(
    prisma.battlePassSeason,
    "upsert",
    (async () => ({
      id: SEASON_ID,
      year: 2026,
      month: 8,
      status: "ACTIVE",
      isPubliclyVisible: false,
      startsAt: new Date("2026-08-01T03:00:00.000Z"),
      endsAt: new Date("2026-09-01T03:00:00.000Z")
    })) as unknown as typeof prisma.battlePassSeason.upsert
  );
  const originalFindProgress = prisma.battlePassProgress.findUnique;
  let progressQueries = 0;
  prisma.battlePassProgress.findUnique = (async () => {
    progressQueries += 1;
    return null;
  }) as unknown as typeof prisma.battlePassProgress.findUnique;

  try {
    const status = await battlePassService.getStatus(USER_ID);

    assert.equal(status.available, false);
    assert.deepEqual(status.rewardsFree, []);
    assert.deepEqual(status.rewardsPremium, []);
    assert.equal(progressQueries, 0);
  } finally {
    prisma.battlePassProgress.findUnique = originalFindProgress;
    restoreSeasonUpsert();
    restoreTransaction();
  }
});
