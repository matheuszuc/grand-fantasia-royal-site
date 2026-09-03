import assert from "node:assert/strict";
import test from "node:test";

import { gracefulShutdown } from "../src/shutdown.js";

test("encerramento aguarda filas, checkpoint e logger antes de destruir o cliente", async () => {
  const events = [];
  let release;
  const queue = new Promise((resolve) => { release = () => { events.push("queue"); resolve(); }; });
  const logger = {
    info: async () => { events.push("info"); },
    warn: async () => { events.push("warn"); },
    flush: async () => { events.push("logger-flush"); }
  };
  const promise = gracefulShutdown({
    client: { destroy: () => { events.push("destroy"); } },
    queues: new Map([["channel", queue]]),
    checkpoints: { flush: async () => { events.push("checkpoint-flush"); } },
    logger,
    timeoutMs: 1000
  });
  await Promise.resolve();
  assert.equal(events.includes("destroy"), false);
  release();
  assert.deepEqual(await promise, { timedOut: false });
  assert.ok(events.indexOf("queue") < events.indexOf("destroy"));
  assert.ok(events.indexOf("checkpoint-flush") < events.indexOf("destroy"));
  assert.ok(events.indexOf("logger-flush") < events.indexOf("destroy"));
});

test("encerramento respeita o timeout maximo quando uma fila nao termina", async () => {
  let destroyed = false;
  const never = new Promise(() => {});
  const logger = { info: async () => {}, warn: async () => {}, flush: async () => {} };
  const startedAt = Date.now();
  const result = await gracefulShutdown({
    client: { destroy: () => { destroyed = true; } },
    queues: new Map([["channel", never]]),
    checkpoints: { flush: async () => {} },
    logger,
    timeoutMs: 10
  });
  assert.deepEqual(result, { timedOut: true });
  assert.equal(destroyed, true);
  assert.ok(Date.now() - startedAt < 500);
});
