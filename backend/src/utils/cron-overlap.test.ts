import assert from "node:assert/strict";
import { readdir, readFile } from "node:fs/promises";
import test, { mock } from "node:test";

import cron from "node-cron";

import { env } from "../config/env.js";
import { missionStateService } from "../modules/battle-pass/mission-state.service.js";
import { registerMissionStateCron } from "../modules/battle-pass/mission-state-cron.service.js";
import { trackScheduledOperation } from "./server-shutdown.js";

// node-cron so aplica noOverlap quando o callback devolve a promise da execucao.
// Com `void trackScheduledOperation(...)` o callback termina na hora e execucoes
// longas se acumulam (em producao: 4 passadas de mission_state simultaneas).
test("noOverlap so bloqueia sobreposicao quando o callback devolve a promise", async () => {
  let active = 0;
  let maxActive = 0;
  const slowJob = () => {
    active += 1;
    maxActive = Math.max(maxActive, active);
    return new Promise<void>((resolve) => setTimeout(() => { active -= 1; resolve(); }, 2_500));
  };
  const task = cron.schedule("* * * * * *", () => trackScheduledOperation(slowJob, "overlap_probe"), { noOverlap: true });
  try {
    await new Promise((resolve) => setTimeout(resolve, 4_200));
  } finally {
    await task.destroy();
  }
  assert.equal(maxActive, 1);
  while (active > 0) await new Promise((resolve) => setTimeout(resolve, 50));
});

test("nenhum cron descarta a promise de trackScheduledOperation", async () => {
  const modulesDir = new URL("../modules/", import.meta.url);
  const entries = await readdir(modulesDir, { recursive: true });
  const offenders: string[] = [];
  for (const entry of entries) {
    if (!entry.endsWith(".ts") || entry.endsWith(".test.ts")) continue;
    const source = await readFile(new URL(entry, modulesDir), "utf8");
    if (/void\s+trackScheduledOperation\(/.test(source)) offenders.push(entry);
  }
  assert.deepEqual(offenders, []);
});

test("callback do cron de missoes devolve a promise rastreada", async () => {
  const previousExpression = env.BATTLE_PASS_MISSION_CRON_EXPRESSION;
  env.BATTLE_PASS_MISSION_CRON_EXPRESSION = "*/2 * * * *";
  let callback: (() => unknown) | undefined;
  mock.method(cron, "validate", () => true);
  mock.method(cron, "schedule", (_expression: unknown, cb: () => unknown, options: { noOverlap?: boolean }) => {
    callback = cb;
    assert.equal(options?.noOverlap, true);
    return { stop: async () => undefined, destroy: async () => undefined };
  });
  let release!: () => void;
  mock.method(missionStateService, "runCheck", () => new Promise((resolve) => {
    release = () => resolve({
      usersChecked: 0, charactersChecked: 0, missionsProbed: 0, baselinesCreated: 0,
      completionsDetected: 0, xpGranted: 0, errors: 0, interruptedByShutdown: false
    });
  }));
  try {
    registerMissionStateCron();
    assert.ok(callback);
    const result = callback();
    assert.ok(result instanceof Promise);
    release();
    await result;
  } finally {
    env.BATTLE_PASS_MISSION_CRON_EXPRESSION = previousExpression;
    mock.restoreAll();
  }
});
