import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import test, { mock } from "node:test";

import cron, { type ScheduledTask } from "node-cron";

import { env } from "../../config/env.js";
import { gameDeliveryService } from "./game-delivery.service.js";
import { registerGameDeliveryCron, runGameDeliveryJob } from "./game-delivery-cron.service.js";

test("servidor registra o cron recorrente de entregas", async () => {
  const serverSource = await readFile(new URL("../../server.ts", import.meta.url), "utf8");

  assert.match(serverSource, /registerGameDeliveryCron\(\)/);
});

test("cron de entregas e registrado, executa a fila e pode ser encerrado sem timer pendente", async () => {
  const previousExpression = env.GAME_DELIVERY_CRON_EXPRESSION;
  env.GAME_DELIVERY_CRON_EXPRESSION = "*/5 * * * *";
  let scheduledCallback: (() => void) | undefined;
  let stopCalls = 0;
  let destroyCalls = 0;
  const fakeTask = {
    stop: async () => { stopCalls += 1; },
    destroy: async () => { destroyCalls += 1; }
  } as unknown as ScheduledTask;

  mock.method(cron, "validate", () => true);
  const schedule = mock.method(cron, "schedule", (
    _expression: Parameters<typeof cron.schedule>[0],
    callback: Parameters<typeof cron.schedule>[1],
    options: Parameters<typeof cron.schedule>[2]
  ) => {
    scheduledCallback = callback as () => void;
    assert.equal(options?.noOverlap, true);
    return fakeTask;
  });
  const processPending = mock.method(gameDeliveryService, "processPendingDeliveries", async () => []);

  try {
    const task = registerGameDeliveryCron();
    assert.equal(task, fakeTask);
    assert.equal(schedule.mock.callCount(), 1);
    assert.ok(scheduledCallback);
    scheduledCallback();
    await new Promise((resolvePromise) => setImmediate(resolvePromise));
    assert.equal(processPending.mock.callCount(), 1);

    await task?.stop();
    await task?.destroy();
    assert.equal(stopCalls, 1);
    assert.equal(destroyCalls, 1);

    await runGameDeliveryJob();
    assert.equal(processPending.mock.callCount(), 2);
  } finally {
    env.GAME_DELIVERY_CRON_EXPRESSION = previousExpression;
    mock.restoreAll();
  }
});
