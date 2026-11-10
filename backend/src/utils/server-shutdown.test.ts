import assert from "node:assert/strict";
import test from "node:test";

import {
  beginScheduledOperationShutdown,
  createShutdownHandler,
  getScheduledOperationSnapshot,
  runShutdownSequence,
  trackScheduledOperation,
  waitForScheduledOperations
} from "./server-shutdown.js";

test("shutdown waits for an accepted scheduled operation to finish", async () => {
  let finish!: () => void;
  const transaction = new Promise<void>((resolve) => { finish = resolve; });
  let committed = false;
  const operation = trackScheduledOperation(async () => {
    await transaction;
    committed = true;
  }, "financial-reconciliation");
  assert.ok(operation);
  assert.deepEqual(getScheduledOperationSnapshot().map(({ name }) => name), ["financial-reconciliation"]);

  let drained = false;
  const drain = waitForScheduledOperations().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false);
  finish();
  await drain;
  assert.equal(committed, true);
  assert.equal(drained, true);
});

test("global shutdown deadline stops later database cleanup and reports each stage", async () => {
  const events: Array<{ name: string; status: string }> = [];
  let databaseCleanupStarted = false;
  await assert.rejects(runShutdownSequence([
    { name: "scheduled_operations", run: () => new Promise<void>(() => undefined) },
    { name: "fastify", run: () => { databaseCleanupStarted = true; } },
    { name: "prisma", run: () => { databaseCleanupStarted = true; } }
  ], (name, event) => events.push({ name, status: event.status }), 20), AggregateError);

  assert.equal(databaseCleanupStarted, false);
  assert.deepEqual(events, [
    { name: "scheduled_operations", status: "started" },
    { name: "scheduled_operations", status: "timed_out" },
    { name: "fastify", status: "skipped" },
    { name: "prisma", status: "skipped" }
  ]);
});

test("stages remaining after the global deadline are logged as skipped", async () => {
  const events: Array<{ name: string; status: string }> = [];
  await assert.rejects(runShutdownSequence([
    { name: "scheduled_tasks", run: () => undefined },
    { name: "fastify", run: () => undefined },
    { name: "prisma", run: () => undefined }
  ], (name, event) => events.push({ name, status: event.status }), 0), AggregateError);
  assert.deepEqual(events, [
    { name: "scheduled_tasks", status: "skipped" },
    { name: "fastify", status: "skipped" },
    { name: "prisma", status: "skipped" }
  ]);
});

test("normal shutdown logs start and completion for every stage", async () => {
  const events: Array<{ name: string; status: string }> = [];
  await runShutdownSequence([
    { name: "scheduled_tasks", run: () => undefined },
    { name: "prisma", run: async () => undefined }
  ], (name, event) => events.push({ name, status: event.status }), 100);
  assert.deepEqual(events, [
    { name: "scheduled_tasks", status: "started" },
    { name: "scheduled_tasks", status: "completed" },
    { name: "prisma", status: "started" },
    { name: "prisma", status: "completed" }
  ]);
});

test("shutdown signal handler runs once for SIGTERM and SIGINT", async () => {
  let finish!: () => void;
  const pending = new Promise<void>((resolve) => { finish = resolve; });
  const calls: string[] = [];
  const handler = createShutdownHandler(async (signal) => {
    calls.push(signal);
    await pending;
  }, () => assert.fail("shutdown should finish without errors"));
  const term = handler("SIGTERM");
  const interrupt = handler("SIGINT");
  assert.equal(term, interrupt);
  finish();
  await term;
  assert.deepEqual(calls, ["SIGTERM"]);
});

test("scheduled operations are rejected after shutdown begins", async () => {
  beginScheduledOperationShutdown();
  let started = false;
  assert.equal(trackScheduledOperation(() => { started = true; }, "late-cron"), null);
  assert.equal(started, false);
});

