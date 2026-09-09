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
  isCreditableMissionValue,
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

// Apenas Complete (1) credita. Este teste ancora a decisao documentada no servico —
// se algum dia Approval/OnReward passarem a contar, ele precisa mudar junto.
test("mission state: apenas o valor 1 (Complete) e creditavel", () => {
  assert.equal(isCreditableMissionValue(1), true);
  for (const value of [0, 2, 3, 4, 5, 6, 7]) {
    assert.equal(isCreditableMissionValue(value), false, `valor ${value} nao deve creditar`);
  }
});

test("mission state: primeira observacao so cria baseline, nunca credita", async () => {
  const store = baselineStore();
  const game = stubGameDatabase(1);
  const grant = stubGrant();
  try {
    const summary = await missionStateService.runCheck();
    assert.equal(summary.baselinesCreated > 0, true);
    assert.equal(summary.completionsDetected, 0);
    assert.equal(grant.calls.length, 0);
    const row = store.rows.find((entry) => entry.missionId === MISSION_ID)!;
    assert.equal(row.lastValue, 1);
    assert.equal(row.completionCount, 0);
  } finally {
    grant.restore();
    game.restore();
    store.restore();
  }
});

test("mission state: transicao OnGoing -> Complete credita o XP da missao", async () => {
  const store = baselineStore([
    {
      id: "seed-1",
      userId: USER_A,
      playerId: PLAYER_ID,
      missionId: MISSION_ID,
      lastValue: 3,
      lastResult: "OnGoing",
      completionCount: 0,
      lastCheckedAt: new Date()
    }
  ]);
  const game = stubGameDatabase(1);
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
    assert.equal(row.lastValue, 1);
    assert.equal(row.completionCount, 1);
  } finally {
    grant.restore();
    game.restore();
    store.restore();
  }
});

test("mission state: estado que ja era Complete nao credita de novo (idempotencia)", async () => {
  const store = baselineStore([
    {
      id: "seed-1",
      userId: USER_A,
      playerId: PLAYER_ID,
      missionId: MISSION_ID,
      lastValue: 3,
      lastResult: "OnGoing",
      completionCount: 0,
      lastCheckedAt: new Date()
    }
  ]);
  const game = stubGameDatabase(1);
  const grant = stubGrant();
  try {
    await missionStateService.runCheck();
    assert.equal(grant.calls.length, 1);

    // Segunda e terceira passadas: o estado continua Complete, sem nova transicao.
    await missionStateService.runCheck();
    await missionStateService.runCheck();
    assert.equal(grant.calls.length, 1, "nao pode creditar de novo enquanto continuar Complete");
    assert.equal(store.rows.find((entry) => entry.id === "seed-1")!.completionCount, 1);
  } finally {
    grant.restore();
    game.restore();
    store.restore();
  }
});

test("mission state: missao repetivel credita de novo apos voltar a OnGoing e concluir", async () => {
  const store = baselineStore([
    {
      id: "seed-1",
      userId: USER_A,
      playerId: PLAYER_ID,
      missionId: MISSION_ID,
      lastValue: 1,
      lastResult: "Complete",
      completionCount: 1,
      lastCheckedAt: new Date()
    }
  ]);
  const grant = stubGrant();
  let game = stubGameDatabase(3);
  try {
    await missionStateService.runCheck();
    assert.equal(grant.calls.length, 0);
    assert.equal(store.rows[0]!.lastValue, 3);
  } finally {
    game.restore();
  }

  game = stubGameDatabase(1);
  try {
    await missionStateService.runCheck();
    assert.equal(grant.calls.length, 1);
    assert.equal(
      grant.calls[0]!.sourceReference,
      `mission:${MISSION_ID}:player-${PLAYER_ID}:completion-2`
    );
    assert.equal(store.rows[0]!.completionCount, 2);
  } finally {
    grant.restore();
    game.restore();
    store.restore();
  }
});

test("mission state: Approval, OnGoing, OnReward e Failed nao creditam XP", async () => {
  for (const value of [2, 3, 4, 5, 6, 7]) {
    const store = baselineStore([
      {
        id: "seed-1",
        userId: USER_A,
        playerId: PLAYER_ID,
        missionId: MISSION_ID,
        lastValue: 0,
        lastResult: "None",
        completionCount: 0,
        lastCheckedAt: new Date()
      }
    ]);
    const game = stubGameDatabase(value);
    const grant = stubGrant();
    try {
      const summary = await missionStateService.runCheck();
      assert.equal(summary.completionsDetected, 0, `valor ${value} nao pode contar como conclusao`);
      assert.equal(grant.calls.length, 0, `valor ${value} nao pode creditar XP`);
      assert.equal(store.rows[0]!.lastValue, value);
      assert.equal(store.rows[0]!.completionCount, 0);
    } finally {
      grant.restore();
      game.restore();
      store.restore();
    }
  }
});

test("mission state: consolida multiplas linhas (shards) preferindo a conclusao", () => {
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
