import assert from "node:assert/strict";
import test from "node:test";

import { createProcessShutdown, type ProcessShutdownDeps } from "./process-shutdown.js";
import { runShutdownSequence, trackScheduledOperation, waitForScheduledOperations, type ShutdownStepEvent } from "./server-shutdown.js";

function fakeDeps() {
  const exits: number[] = [];
  const errors: Array<{ signal: string; error: unknown }> = [];
  const timers: Array<{ fn: () => void; ms: number; unrefCalled: boolean }> = [];
  let watchdogCalls = 0;
  const deps: ProcessShutdownDeps = {
    exit: (code) => { exits.push(code); },
    setTimer: (fn, ms) => {
      const timer = { fn, ms, unrefCalled: false };
      timers.push(timer);
      return { unref: () => { timer.unrefCalled = true; } };
    },
    onWatchdog: () => { watchdogCalls += 1; },
    onError: (signal, error) => { errors.push({ signal, error }); }
  };
  return { deps, exits, errors, timers, watchdogCalls: () => watchdogCalls };
}

test("clean shutdown exits with code 0", async () => {
  const fake = fakeDeps();
  const shutdown = createProcessShutdown(async () => undefined, 80_000, fake.deps);
  await shutdown("SIGTERM");
  assert.deepEqual(fake.exits, [0]);
  assert.equal(fake.errors.length, 0);
  assert.equal(fake.timers[0]?.unrefCalled, true);
});

test("timed out scheduled operation skips later steps and exits with code 1", async () => {
  let release!: () => void;
  const stuck = trackScheduledOperation(() => new Promise<void>((resolve) => { release = resolve; }), "stuck-operation");
  assert.ok(stuck);
  const events: Array<{ name: string; status: ShutdownStepEvent["status"] }> = [];
  let fastifyClosed = false;
  const fake = fakeDeps();
  const shutdown = createProcessShutdown(() => runShutdownSequence([
    { name: "scheduled_operations", run: () => waitForScheduledOperations() },
    { name: "fastify", run: () => { fastifyClosed = true; } }
  ], (name, event) => { events.push({ name, status: event.status }); }, 50), 80_000, fake.deps);

  try {
    await shutdown("SIGTERM");
    assert.ok(events.some((event) => event.name === "scheduled_operations" && event.status === "timed_out"));
    assert.ok(events.some((event) => event.name === "fastify" && event.status === "skipped"));
    assert.equal(fastifyClosed, false);
    assert.deepEqual(fake.exits, [1]);
    assert.equal(fake.errors.length, 1);
    assert.equal(fake.errors[0]?.signal, "SIGTERM");
  } finally {
    // Leave the module-level registry empty for any later test in this file.
    release();
    await stuck;
  }
});

test("watchdog forces exit(1) when the sequence never settles", async () => {
  const fake = fakeDeps();
  const shutdown = createProcessShutdown(() => new Promise<void>(() => undefined), 75_000 + 5_000, fake.deps);
  void shutdown("SIGTERM");
  await Promise.resolve();
  assert.equal(fake.timers.length, 1);
  assert.equal(fake.timers[0]?.ms, 80_000);
  assert.deepEqual(fake.exits, []);
  fake.timers[0]!.fn();
  assert.equal(fake.watchdogCalls(), 1);
  assert.deepEqual(fake.exits, [1]);
});

test("SIGTERM followed by SIGINT runs the shutdown only once", async () => {
  const fake = fakeDeps();
  let runs = 0;
  const shutdown = createProcessShutdown(async () => { runs += 1; }, 80_000, fake.deps);
  const first = shutdown("SIGTERM");
  const second = shutdown("SIGINT");
  assert.equal(first, second);
  await Promise.all([first, second]);
  assert.equal(runs, 1);
  assert.deepEqual(fake.exits, [0]);
  assert.equal(fake.timers.length, 1);
});
