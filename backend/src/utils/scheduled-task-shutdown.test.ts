import assert from "node:assert/strict";
import test from "node:test";

import type { ScheduledTask } from "node-cron";

import { stopScheduledTasks } from "./scheduled-task-shutdown.js";
import { closePools, createShutdownHandler, runShutdownSequence, trackScheduledOperation, waitForScheduledOperations, type ShutdownStepEvent } from "./server-shutdown.js";

test("shutdown para e destroi todos os crons registrados", async () => {
  const calls: string[] = [];
  const task = (name: string) => ({
    stop: async () => { calls.push(`${name}:stop`); },
    destroy: async () => { calls.push(`${name}:destroy`); }
  }) as unknown as ScheduledTask;

  await stopScheduledTasks([task("one"), task("two")]);

  assert.deepEqual(calls, ["one:stop", "one:destroy", "two:stop", "two:destroy"]);
});

test("shutdown de SIGTERM/SIGINT aguarda uma operacao ativa e so executa uma vez", async () => {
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
  assert.deepEqual(calls, ["SIGTERM"]);
  finish();
  await term;
});

test("shutdown registra duracao, tenta todas as etapas e reporta falhas", async () => {
  const calls: string[] = [];
  const logs: Array<{ name: string; status: ShutdownStepEvent["status"]; durationMs: number; error?: unknown }> = [];
  await assert.rejects(runShutdownSequence([
    { name: "fastify", run: async () => { calls.push("fastify"); throw new Error("open connection"); } },
    { name: "pools", run: () => { calls.push("pools"); } },
    { name: "prisma", run: async () => { calls.push("prisma"); } }
  ], (name: string, event: ShutdownStepEvent) => { logs.push({ name, ...event }); }), AggregateError);
  assert.deepEqual(calls, ["fastify", "pools", "prisma"]);
  assert.deepEqual(logs.map(({ name, status }) => ({ name, status })), [
    { name: "fastify", status: "started" },
    { name: "fastify", status: "failed" },
    { name: "pools", status: "started" },
    { name: "pools", status: "completed" },
    { name: "prisma", status: "started" },
    { name: "prisma", status: "completed" }
  ]);
  assert.ok(logs.every(({ durationMs }) => durationMs >= 0));
  assert.match(String(logs.find(({ status }) => status === "failed")?.error), /open connection/);
});

test("shutdown aguarda conexoes abertas nos pools e tenta fechar os pools restantes em erro", async () => {
  let finish!: () => void;
  const connectionInUse = new Promise<void>((resolve) => { finish = resolve; });
  const closed: string[] = [];
  let complete = false;
  const ending = closePools([
    { end: async () => { await connectionInUse; closed.push("checked-out"); } },
    { end: async () => { closed.push("idle"); throw new Error("pool close failed"); } }
  ]).finally(() => { complete = true; });
  await Promise.resolve();
  assert.equal(complete, false);
  finish();
  await assert.rejects(ending, AggregateError);
  assert.deepEqual(closed, ["idle", "checked-out"]);
});

test("shutdown aguarda uma operacao financeira agendada antes de seguir para desconectar os bancos", async () => {
  let finishTransaction!: () => void;
  const transaction = new Promise<void>((resolve) => { finishTransaction = resolve; });
  let started!: () => void;
  const operationStarted = new Promise<void>((resolve) => { started = resolve; });
  let committed = false;
  let drained = false;
  void trackScheduledOperation(async () => {
    started();
    await transaction;
    committed = true;
  });
  await operationStarted;
  const waiting = waitForScheduledOperations().then(() => { drained = true; });
  await Promise.resolve();
  assert.equal(drained, false);
  assert.equal(committed, false);
  finishTransaction();
  await waiting;
  assert.equal(committed, true);
  assert.equal(drained, true);
});
