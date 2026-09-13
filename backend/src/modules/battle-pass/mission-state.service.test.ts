import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { mock } from "node:test";

import cron, { type ScheduledTask } from "node-cron";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gfDatabaseService, type MissionStateRow } from "../game-delivery/gf-database.service.js";
import { battlePassService } from "./battle-pass.service.js";
import { MISSION_XP_BY_ID } from "./battle-pass.logic.js";
import { invitationsService } from "../invitations/invitations.service.js";
import {
  consolidateMissionRows,
  isMissionDeliveryTransition,
  missionStateService,
  resolveEligibleMissionIds
} from "./mission-state.service.js";
import { registerMissionStateCron, runMissionStateJob } from "./mission-state-cron.service.js";

const USER_A = "00000000-0000-0000-0000-000000000001";
const LOGIN_A = "playerA";
const PLAYER_ID = 4242;
const MISSION_ID = 8011;
const MISSION_XP = MISSION_XP_BY_ID[MISSION_ID]!;

// Mesmo motivo documentado em arena-wins.service.test.ts: os delegates do Prisma
// Client v6 sao Proxies lazy e nao funcionam com mock.method(); atribuicao direta
// da propriedade funciona.
function stubPrismaMethod<T extends object, K extends keyof T>(target: T, method: K, impl: T[K]) {
  const original = target[method];
  target[method] = impl;
  return () => {
    target[method] = original;
  };
}

type BaselineRow = {
  id: string;
  userId: string;
  playerId: number;
  missionId: number;
  lastValue: number;
  lastResult: string;
  completionCount: number;
  lastCheckedAt: Date;
};

// Store em memoria de MissionStateBaseline, replicando o unique (playerId, missionId)
// e o updateMany com concorrencia otimista usado pelo servico.
function baselineStore(seed: BaselineRow[] = []) {
  const rows: BaselineRow[] = [...seed];
  const restores: Array<() => void> = [];

  restores.push(
    stubPrismaMethod(prisma.missionStateBaseline, "findUnique", (async (args: any) => {
      const { playerId, missionId } = args.where.playerId_missionId;
      return rows.find((row) => row.playerId === playerId && row.missionId === missionId) ?? null;
    }) as typeof prisma.missionStateBaseline.findUnique)
  );

  restores.push(
    stubPrismaMethod(prisma.missionStateBaseline, "create", (async (args: any) => {
      const created: BaselineRow = {
        id: `id-${rows.length + 1}`,
        userId: args.data.userId,
        playerId: args.data.playerId,
        missionId: args.data.missionId,
        lastValue: args.data.lastValue,
        lastResult: args.data.lastResult,
        completionCount: args.data.completionCount ?? 0,
        lastCheckedAt: args.data.lastCheckedAt ?? new Date()
      };
      rows.push(created);
      return created;
    }) as typeof prisma.missionStateBaseline.create)
  );

  restores.push(
    stubPrismaMethod(prisma.missionStateBaseline, "update", (async (args: any) => {
      const row = rows.find((entry) => entry.id === args.where.id);
      if (!row) throw new Error(`baseline row ${args.where.id} not found`);
      Object.assign(row, args.data);
      return row;
    }) as typeof prisma.missionStateBaseline.update)
  );

  restores.push(
    stubPrismaMethod(prisma.missionStateBaseline, "updateMany", (async (args: any) => {
      const row = rows.find((entry) => entry.id === args.where.id);
      if (!row) return { count: 0 };
      if (
        args.where.completionCount !== undefined &&
        row.completionCount !== args.where.completionCount
      ) {
        return { count: 0 };
      }
      Object.assign(row, args.data);
      return { count: 1 };
    }) as typeof prisma.missionStateBaseline.updateMany)
  );

  restores.push(
    stubPrismaMethod(prisma.gameAccount, "findMany", (async () => [
      { userId: USER_A, gameLogin: LOGIN_A }
    ]) as typeof prisma.gameAccount.findMany)
  );

  return {
    rows,
    restore: () => {
      for (const restore of restores.reverse()) restore();
    }
  };
}

// Mock da chamada ao banco do jogo. A funcao SQL public.mission_get ainda nao foi
// criada no gf_gs de producao (fica a cargo do parceiro tecnico), entao toda a
// logica e exercitada contra o CONTRATO da funcao: uma linha por shard, com os
// campos value/result nos valores possiveis documentados.
function stubGameDatabase(missionValue: number, options: { rows?: MissionStateRow[] } = {}) {
  const restores: Array<() => void> = [];

  // Restringe a varredura a uma unica missao para que as asserticoes sobre numero
  // de creditos isolem o comportamento sob teste.
  const previousAllowlist = env.BATTLE_PASS_ELIGIBLE_QUEST_IDS;
  env.BATTLE_PASS_ELIGIBLE_QUEST_IDS = String(MISSION_ID);
  restores.push(() => {
    env.BATTLE_PASS_ELIGIBLE_QUEST_IDS = previousAllowlist;
  });
  restores.push(
    stubPrismaMethod(gfDatabaseService, "isConfigured", (() => true) as typeof gfDatabaseService.isConfigured)
  );
  restores.push(
    stubPrismaMethod(
      gfDatabaseService,
      "getCharacterIdsByAccountLogins",
      (async () => [
        { id: PLAYER_ID, account_name: LOGIN_A, given_name: "PlayerAChar1" }
      ]) as typeof gfDatabaseService.getCharacterIdsByAccountLogins
    )
  );

  const calls: Array<{ playerId: number; missionId: number }> = [];
  restores.push(
    stubPrismaMethod(gfDatabaseService, "getMissionState", (async (playerId: number, missionId: number) => {
      calls.push({ playerId, missionId });
      if (options.rows) return options.rows;
      return [
        {
          shard: "1",
          pid: playerId,
          mission_id: missionId,
          idx: Math.floor((missionId - 1) / 10),
          slot: (missionId - 1) % 10,
          state_raw: missionValue << (3 * ((missionId - 1) % 10)),
          value: missionValue,
          result: ["None", "Complete", "Approval", "OnGoing", "OnReward", "Disable", "Preview", "Failed"][
            missionValue
          ]!
        }
      ] satisfies MissionStateRow[];
    }) as typeof gfDatabaseService.getMissionState)
  );

  return {
    calls,
    restore: () => {
      for (const restore of restores.reverse()) restore();
    }
  };
}

function stubGrant() {
  const calls: Array<{ userId: string; sourceReference: string; xpAmount: number }> = [];
  const seen = new Set<string>();
  const restore = stubPrismaMethod(
    battlePassService,
    "grantQuestXpForCompletion",
    (async (userId: string, sourceReference: string, xpAmount: number) => {
      calls.push({ userId, sourceReference, xpAmount });
      if (seen.has(sourceReference)) {
        return { duplicate: true, grantedXp: 0 } as any;
      }
      seen.add(sourceReference);
      return { duplicate: false, grantedXp: xpAmount } as any;
    }) as typeof battlePassService.grantQuestXpForCompletion
  );
  const restoreInvitations = stubPrismaMethod(
    invitationsService,
    "recordMissionActivity",
    (async () => true) as typeof invitationsService.recordMissionActivity
  );
  return {
    calls,
    restore: () => {
      restoreInvitations();
      restore();
    }
  };
}

test("mission state: apenas a transicao OnReward -> Approval representa entrega", () => {
  assert.equal(isMissionDeliveryTransition(4, 2), true);
  for (const [previous, current] of [[3, 4], [2, 3], [2, 2], [4, 4], [3, 2], [3, 1]]) {
    assert.equal(isMissionDeliveryTransition(previous!, current!), false);
  }
});

test("mission state: primeira observacao em Approval so cria baseline, nunca credita", async () => {
  const store = baselineStore();
  const game = stubGameDatabase(2);
  const grant = stubGrant();
  try {
    const summary = await missionStateService.runCheck();
    assert.equal(summary.baselinesCreated > 0, true);
    assert.equal(summary.completionsDetected, 0);
    assert.equal(grant.calls.length, 0);
    const row = store.rows.find((entry) => entry.missionId === MISSION_ID)!;
    assert.equal(row.lastValue, 2);
    assert.equal(row.completionCount, 0);
  } finally {
    grant.restore();
    game.restore();
    store.restore();
  }
});

test("mission state: transicao OnReward -> Approval credita exatamente uma conclusao", async () => {
  const store = baselineStore([
    {
      id: "seed-1",
      userId: USER_A,
      playerId: PLAYER_ID,
      missionId: MISSION_ID,
      lastValue: 4,
      lastResult: "OnReward",
      completionCount: 0,
      lastCheckedAt: new Date()
    }
  ]);
  const game = stubGameDatabase(2);
  const grant = stubGrant();
  try {
    const summary = await missionStateService.runCheck();
    assert.equal(summary.completionsDetected, 1);
    assert.equal(summary.xpGranted, MISSION_XP);
    assert.equal(grant.calls.length, 1);
    assert.equal(grant.calls[0]!.userId, USER_A);
    assert.equal(grant.calls[0]!.xpAmount, MISSION_XP);
    assert.equal(
      grant.calls[0]!.sourceReference,
      `mission:${MISSION_ID}:player-${PLAYER_ID}:completion-1`
    );
    const row = store.rows.find((entry) => entry.id === "seed-1")!;
    assert.equal(row.lastValue, 2);
    assert.equal(row.completionCount, 1);
  } finally {
    grant.restore();
    game.restore();
    store.restore();
  }
});

test("mission state: entrega cria evento e progresso; retry apos falha do baseline nao duplica XP", async () => {
  const store = baselineStore([{
    id: "seed-1", userId: USER_A, playerId: PLAYER_ID, missionId: MISSION_ID,
    lastValue: 4, lastResult: "OnReward", completionCount: 0, lastCheckedAt: new Date()
  }]);
  const game = stubGameDatabase(2);
  const events: Array<{ sourceReference: string; xpAmount: number; source: string }> = [];
  const progress = { id: "progress-1", currentXp: 0, currentLevel: 1 };
  const restores: Array<() => void> = [];
  const stub = (target: any, method: string, implementation: any) => {
    restores.push(stubPrismaMethod(target, method, implementation));
  };
  stub(prisma, "$transaction", async (fn: any) => fn(prisma));
  stub(prisma, "$queryRaw", async () => []);
  stub(prisma.user, "findUnique", async () => ({ discordUserId: "123456789012345678" }));
  stub(prisma.battlePassSeason, "upsert", async () => ({ id: "season-1" }));
  stub(prisma.battlePassProgress, "findUnique", async () => ({ ...progress }));
  stub(prisma.battlePassProgress, "findUniqueOrThrow", async () => ({ ...progress }));
  stub(prisma.battlePassProgress, "update", async (args: any) => Object.assign(progress, args.data));
  stub(prisma.battlePassXpEvent, "findUnique", async (args: any) =>
    events.find(event => event.sourceReference === args.where.seasonId_userId_source_sourceReference.sourceReference) ?? null);
  stub(prisma.battlePassXpEvent, "create", async (args: any) => {
    events.push(args.data);
    return args.data;
  });
  stub(battlePassService, "buildStatusTx", async () => ({}));
  stub(invitationsService, "recordMissionActivity", async () => true);
  const updateBaseline = prisma.missionStateBaseline.updateMany;
  let failOnce = true;
  stub(prisma.missionStateBaseline, "updateMany", async (args: any) => {
    if (failOnce) {
      failOnce = false;
      throw new Error("simulated baseline write failure after XP commit");
    }
    return updateBaseline(args);
  });
  stub(console, "error", () => {});
  try {
    const first = await missionStateService.runCheck();
    assert.equal(first.errors, 1);
    assert.equal(events.length, 1);
    assert.equal(events[0]!.source, "QUEST");
    assert.equal(events[0]!.xpAmount, MISSION_XP);
    assert.equal(events[0]!.sourceReference, `mission:${MISSION_ID}:player-${PLAYER_ID}:completion-1`);
    assert.equal(progress.currentXp, MISSION_XP);
    assert.equal(store.rows[0]!.completionCount, 0);
    const retry = await missionStateService.runCheck();
    assert.equal(retry.errors, 0);
    assert.equal(retry.completionsDetected, 1);
    assert.equal(retry.xpGranted, 0);
    assert.equal(store.rows[0]!.completionCount, 1);
    await missionStateService.runCheck();
    assert.equal(events.length, 1);
    assert.equal(progress.currentXp, MISSION_XP);
    assert.equal(store.rows[0]!.completionCount, 1);
  } finally {
    for (const restore of restores.reverse()) restore();
    game.restore();
    store.restore();
  }
});

test("mission state: ciclo repetivel 2 -> 3 -> 4 -> 2 credita uma vez por entrega", async () => {
  const store = baselineStore([
    {
      id: "seed-1",
      userId: USER_A,
      playerId: PLAYER_ID,
      missionId: MISSION_ID,
      lastValue: 2,
      lastResult: "Approval",
      completionCount: 0,
      lastCheckedAt: new Date()
    }
  ]);
  const grant = stubGrant();
  try {
    for (const expectedCount of [1, 2]) {
      for (const value of [3, 4, 4, 2, 2, 2]) {
        const game = stubGameDatabase(value);
        try {
          await missionStateService.runCheck();
        } finally {
          game.restore();
        }
      }
      assert.equal(grant.calls.length, expectedCount);
      assert.equal(store.rows[0]!.completionCount, expectedCount);
      assert.equal(
        grant.calls[expectedCount - 1]!.sourceReference,
        `mission:${MISSION_ID}:player-${PLAYER_ID}:completion-${expectedCount}`
      );
    }
  } finally {
    grant.restore();
    store.restore();
  }
});

test("mission state: transicoes que nao representam entrega nao creditam XP", async () => {
  for (const [previousValue, currentValue] of [[3, 4], [2, 3], [2, 2], [4, 4], [3, 2], [3, 1], [4, 1]]) {
    const store = baselineStore([
      {
        id: "seed-1",
        userId: USER_A,
        playerId: PLAYER_ID,
        missionId: MISSION_ID,
        lastValue: previousValue!,
        lastResult: ["None", "Complete", "Approval", "OnGoing", "OnReward"][previousValue!]!,
        completionCount: 0,
        lastCheckedAt: new Date()
      }
    ]);
    const game = stubGameDatabase(currentValue!);
    const grant = stubGrant();
    try {
      const summary = await missionStateService.runCheck();
      assert.equal(summary.completionsDetected, 0, `${previousValue} -> ${currentValue} nao pode concluir`);
      assert.equal(grant.calls.length, 0, `${previousValue} -> ${currentValue} nao pode creditar XP`);
      assert.equal(store.rows[0]!.lastValue, currentValue);
      assert.equal(store.rows[0]!.completionCount, 0);
    } finally {
      grant.restore();
      game.restore();
      store.restore();
    }
  }
});

test("mission state: preserva a consolidacao historica entre shards", () => {
  const base = { pid: 1, mission_id: 8011, idx: 801, slot: 0, state_raw: 0 };
  assert.equal(consolidateMissionRows([]).value, 0);
  assert.equal(
    consolidateMissionRows([
      { ...base, shard: "1", value: 3, result: "OnGoing" },
      { ...base, shard: "2", value: 1, result: "Complete" }
    ]).value,
    1
  );
  assert.equal(
    consolidateMissionRows([{ ...base, shard: "1", value: 3, result: "OnGoing" }]).value,
    3
  );
});

test("mission state: allowlist do ambiente restringe as missoes consultadas", async () => {
  const previous = env.BATTLE_PASS_ELIGIBLE_QUEST_IDS;
  try {
    env.BATTLE_PASS_ELIGIBLE_QUEST_IDS = "8010,8011";
    assert.deepEqual(resolveEligibleMissionIds().sort(), [8010, 8011]);

    env.BATTLE_PASS_ELIGIBLE_QUEST_IDS = "";
    assert.deepEqual(
      resolveEligibleMissionIds().sort(),
      Object.keys(MISSION_XP_BY_ID).map(Number).sort()
    );
  } finally {
    env.BATTLE_PASS_ELIGIBLE_QUEST_IDS = previous;
  }
});

test("mission state: a query ao banco do jogo e somente leitura (sem parametro de delecao)", async () => {
  // Guarda-corpo contra regressao: a funcao mission_get tem uma variante com
  // do_delete capaz de resetar o estado da missao. A chamada daqui precisa
  // continuar passando exatamente dois argumentos posicionais.
  const source = await readFile(
    new URL("../game-delivery/gf-database.service.ts", import.meta.url),
    "utf8"
  );
  // Considera apenas as linhas de codigo (comentarios explicam justamente por que
  // do_delete e proibido, entao nao podem contar como violacao).
  const code = source
    .split(/\r?\n/)
    .filter((line) => !line.trimStart().startsWith("//"))
    .join("\n");

  const call = code.slice(code.indexOf("mission_get("));
  assert.match(call, /^mission_get\(\$1::int4, \$2::int4\)/);
  assert.equal(/do_delete/i.test(code), false, "o codigo nunca pode referenciar do_delete");
  assert.equal(/mission_get\([^)]*\$3/.test(code), false, "mission_get nao pode receber 3o argumento");
});

test("mission state: cron so e registrado em server.ts, nunca em buildApp()", async () => {
  const serverSource = await readFile(new URL("../../server.ts", import.meta.url), "utf8");
  const appSource = await readFile(new URL("../../app.ts", import.meta.url), "utf8");

  assert.match(serverSource, /registerMissionStateCron\(\)/);
  assert.equal(/registerMissionStateCron/.test(appSource), false);
});

test("cron de missoes executa a checagem e encerra sem timer pendente", async () => {
  const previousExpression = env.BATTLE_PASS_MISSION_CRON_EXPRESSION;
  env.BATTLE_PASS_MISSION_CRON_EXPRESSION = "*/2 * * * *";
  let scheduledCallback: (() => void) | undefined;
  let stopCalls = 0;
  let destroyCalls = 0;
  const fakeTask = {
    stop: async () => {
      stopCalls += 1;
    },
    destroy: async () => {
      destroyCalls += 1;
    }
  } as unknown as ScheduledTask;

  mock.method(cron, "validate", () => true);
  const schedule = mock.method(cron, "schedule", ((
    _expression: Parameters<typeof cron.schedule>[0],
    callback: Parameters<typeof cron.schedule>[1],
    options: Parameters<typeof cron.schedule>[2]
  ) => {
    scheduledCallback = callback as () => void;
    assert.equal(options?.noOverlap, true);
    return fakeTask;
  }) as typeof cron.schedule);
  const runCheck = stubPrismaMethod(missionStateService, "runCheck", (async () => ({
    usersChecked: 0,
    charactersChecked: 0,
    missionsProbed: 0,
    baselinesCreated: 0,
    completionsDetected: 0,
    xpGranted: 0,
    errors: 0
  })) as typeof missionStateService.runCheck);

  try {
    const task = registerMissionStateCron();
    assert.equal(task, fakeTask);
    assert.equal(schedule.mock.callCount(), 1);
    assert.ok(scheduledCallback);
    scheduledCallback();
    await new Promise((resolvePromise) => setImmediate(resolvePromise));

    await task?.stop();
    await task?.destroy();
    assert.equal(stopCalls, 1);
    assert.equal(destroyCalls, 1);

    await runMissionStateJob();
  } finally {
    runCheck();
    env.BATTLE_PASS_MISSION_CRON_EXPRESSION = previousExpression;
    mock.restoreAll();
  }
});

test("cron de missoes nao e registrado com expressao vazia", () => {
  const previousExpression = env.BATTLE_PASS_MISSION_CRON_EXPRESSION;
  env.BATTLE_PASS_MISSION_CRON_EXPRESSION = "";
  try {
    assert.equal(registerMissionStateCron(), undefined);
  } finally {
    env.BATTLE_PASS_MISSION_CRON_EXPRESSION = previousExpression;
  }
});
