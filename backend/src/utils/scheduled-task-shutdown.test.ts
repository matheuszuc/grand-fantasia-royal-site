import assert from "node:assert/strict";
import test from "node:test";

import type { ScheduledTask } from "node-cron";

import { stopScheduledTasks } from "./scheduled-task-shutdown.js";

test("shutdown para e destroi todos os crons registrados", async () => {
  const calls: string[] = [];
  const task = (name: string) => ({
    stop: async () => { calls.push(`${name}:stop`); },
    destroy: async () => { calls.push(`${name}:destroy`); }
  }) as unknown as ScheduledTask;

  await stopScheduledTasks([task("one"), task("two")]);

  assert.deepEqual(calls, ["one:stop", "one:destroy", "two:stop", "two:destroy"]);
});
