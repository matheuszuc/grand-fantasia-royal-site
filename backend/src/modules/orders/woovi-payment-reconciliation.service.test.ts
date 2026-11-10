import assert from "node:assert/strict";
import test from "node:test";
import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { ordersService } from "./orders.service.js";
import { autoReconcileWooviOrder, AUTO_APPROVE_BLOCKED_EVENT } from "./woovi-auto-reconcile.js";
import {
  registerWooviPaymentReconciliationCron,
  wooviPaymentReconciliationService
} from "./woovi-payment-reconciliation.service.js";
import { installDb, mockWoovi, ORDER_ID, seed, TX_ID, uid, type Db } from "./woovi-test-support.js";

const NOW = new Date("2026-09-27T12:00:00Z");
const approve = (input: Parameters<typeof ordersService.approvePaymentFromVerifiedWebhook>[0]) =>
  ordersService.approvePaymentFromVerifiedWebhook(input);

// Um unico pedido Royal Coin pendente (lucasb09-like); sem credito manual por padrao.
function singleOrderDb(options: { manualCredit?: boolean } = {}): Db {
  const db = seed();
  db.orders = [db.orders[0]!];
  db.payments = [db.payments[0]!];
  if (!options.manualCredit) db.audits = [];
  return db;
}

function counts(db: Db) {
  return {
    wallets: db.wallets.length,
    rewardDeliveries: db.rewardDeliveries.length,
    gameDeliveries: db.gameDeliveries.length,
    progress: db.progress.length
  };
}

test("cron desabilitado por padrao: expressao vazia nao registra job", () => {
  assert.equal(env.WOOVI_PAYMENT_RECONCILE_CRON_EXPRESSION, "");
  assert.equal(registerWooviPaymentReconciliationCron(), undefined);
});

test("cron: Woovi COMPLETED aprova pelo fluxo oficial (carteira, entrega CREDIT_AP, Escala)", async (t) => {
  const db = singleOrderDb();
  const { createCreditAp, processDelivery } = installDb(t, db);
  mockWoovi(t);
  const summary = await wooviPaymentReconciliationService.runOnce(NOW);
  assert.equal(summary.checked, 1);
  assert.equal(summary.approved, 1);
  assert.deepEqual(counts(db), { wallets: 1, rewardDeliveries: 1, gameDeliveries: 1, progress: 1 });
  assert.equal(createCreditAp.mock.calls[0]!.arguments[1]!.apAmount, 1000);
  assert.equal(processDelivery.mock.callCount(), 1);
  assert.equal(db.payments[0]!.status, "approved");
  assert.equal(db.orders[0]!.status, "paid");

  // proxima passada: pedido pago sai da fila, nada novo
  const again = await wooviPaymentReconciliationService.runOnce(new Date(NOW.getTime() + 60 * 60 * 1000));
  assert.equal(again.checked, 0);
  assert.equal(createCreditAp.mock.callCount(), 1);
});

for (const [label, overrides, field] of [
  ["ACTIVE", { status: "pending", statusDetail: "ACTIVE" }, "stillPending"],
  ["EXPIRED", { status: "expired", statusDetail: "EXPIRED" }, "notPaid"],
  ["UNKNOWN", { status: "unknown", statusDetail: "WEIRD" }, "mismatches"],
  ["COMPLETED sem correlationID ecoado", { correlationIDFromProvider: false }, "mismatches"],
  ["COMPLETED com valor divergente", { amountCents: 999 }, "mismatches"],
  ["COMPLETED sem transactionID", { txid: null }, "mismatches"]
] as const) {
  test(`cron: ${label} nunca entrega`, async (t) => {
    const db = singleOrderDb();
    installDb(t, db);
    mockWoovi(t, overrides);
    const summary = await wooviPaymentReconciliationService.runOnce(NOW);
    assert.equal(summary.checked, 1);
    assert.equal(summary[field], 1);
    assert.deepEqual(counts(db), { wallets: 0, rewardDeliveries: 0, gameDeliveries: 0, progress: 0 });
    assert.equal(db.payments[0]!.status, "pending");
  });
}

test("cron: falha na Woovi nao entrega e encerra a passada", async (t) => {
  const db = seed();
  db.audits = [];
  installDb(t, db);
  const woovi = mockWoovi(t);
  woovi.mock.mockImplementation(async () => { throw new Error("timeout"); });
  const summary = await wooviPaymentReconciliationService.runOnce(NOW);
  assert.equal(summary.providerFailures, 1);
  assert.equal(summary.checked, 1, "para no primeiro erro, sem martelar a API");
  assert.deepEqual(counts(db), { wallets: 0, rewardDeliveries: 0, gameDeliveries: 0, progress: 0 });
});

test("cron: backoff evita reconsultar um pedido pendente na passada seguinte", async (t) => {
  const db = singleOrderDb();
  installDb(t, db);
  const woovi = mockWoovi(t, { status: "pending", statusDetail: "ACTIVE" });
  await wooviPaymentReconciliationService.runOnce(NOW);
  await wooviPaymentReconciliationService.runOnce(new Date(NOW.getTime() + 60 * 1000));
  assert.equal(woovi.mock.callCount(), 1);
  await wooviPaymentReconciliationService.runOnce(new Date(NOW.getTime() + 6 * 60 * 1000));
  assert.equal(woovi.mock.callCount(), 2);
});

test("cron: pedidos do Passe Premium ficam de fora (cron proprio)", async (t) => {
  const db = singleOrderDb();
  db.orders[0]!.rewardType = "BATTLE_PASS_PREMIUM";
  installDb(t, db);
  const woovi = mockWoovi(t);
  const summary = await wooviPaymentReconciliationService.runOnce(NOW);
  assert.equal(summary.checked, 0);
  assert.equal(woovi.mock.callCount(), 0);
});

test("cron: lease impede duas execucoes simultaneas", async (t) => {
  const db = singleOrderDb();
  installDb(t, db);
  mockWoovi(t, { status: "pending", statusDetail: "ACTIVE" });
  db.idem.push({ scope: "job_lease", key: "woovi_payment_reconciliation", requestHash: "other", lockedUntil: new Date(Date.now() + 60_000) });
  const summary = await wooviPaymentReconciliationService.runOnce(NOW);
  assert.equal(summary.skipped, "locked");
});

test("cron: execucoes concorrentes criam um unico lease atomico", async (t) => {
  const db = singleOrderDb();
  installDb(t, db);
  const data = {
    scope: "job_lease", key: "woovi_payment_reconciliation", requestMethod: "CRON", requestPath: "woovi_payment_reconciliation",
    requestHash: "lease-token", status: "processing", lockedUntil: new Date(NOW.getTime() + 60_000), expiresAt: new Date(NOW.getTime() + 86_400_000)
  };
  const [first, second] = await Promise.all([
    prisma.idempotencyKey.createMany({ data: [data], skipDuplicates: true }),
    prisma.idempotencyKey.createMany({ data: [data], skipDuplicates: true })
  ]);
  assert.equal(first.count + second.count, 1);
  assert.equal(db.idem.filter((row) => row.scope === "job_lease" && row.key === "woovi_payment_reconciliation").length, 1);
});

for (const [label, lockedUntil] of [
  ["lease expirado", new Date(NOW.getTime() - 1)],
  ["lease liberado", null]
] as const) {
  test(`cron: recupera ${label}`, async (t) => {
    const db = singleOrderDb();
    installDb(t, db);
    mockWoovi(t, { status: "pending", statusDetail: "ACTIVE" });
    db.idem.push({ scope: "job_lease", key: "woovi_payment_reconciliation", requestHash: "old-token", lockedUntil });
    const summary = await wooviPaymentReconciliationService.runOnce(NOW);
    assert.equal(summary.checked, 1);
    const lease = db.idem.find((row) => row.scope === "job_lease" && row.key === "woovi_payment_reconciliation")!;
    assert.notEqual(lease.requestHash, "old-token");
    assert.equal(lease.status, "succeeded");
    assert.equal(lease.lockedUntil, null);
  });
}

test("cron: falha do banco ao inserir lease propaga como erro real", async (t) => {
  const db = singleOrderDb();
  installDb(t, db);
  mockWoovi(t);
  const dbError = new Prisma.PrismaClientKnownRequestError("database unavailable", { code: "P1001", clientVersion: "test" });
  t.mock.method(prisma.idempotencyKey, "createMany", async () => { throw dbError; });
  await assert.rejects(wooviPaymentReconciliationService.runOnce(NOW), (error) => error === dbError);
});

test("cron e polling bloqueiam pedido com AP ja creditado a mao (haya/drugdrug) e auditam uma vez", async (t) => {
  const db = singleOrderDb({ manualCredit: true });
  const { createCreditAp } = installDb(t, db);
  mockWoovi(t);
  const summary = await wooviPaymentReconciliationService.runOnce(NOW);
  assert.equal(summary.blockedManualCredit, 1);
  const order = { ...db.orders[0]!, payment: db.payments[0]! } as never;
  const poll = await autoReconcileWooviOrder(order, "user_status_poll", approve);
  assert.equal(poll.kind, "blocked_manual_credit");
  assert.equal(createCreditAp.mock.callCount(), 0);
  assert.deepEqual(counts(db), { wallets: 0, rewardDeliveries: 0, gameDeliveries: 0, progress: 0 });
  assert.equal(db.audits.filter((a) => a.eventType === AUTO_APPROVE_BLOCKED_EVENT).length, 1);
});

test("webhook + polling + cron simultaneos: somente um fluxo cria carteira/entrega/Escala", async (t) => {
  const db = singleOrderDb();
  const { createCreditAp } = installDb(t, db);
  mockWoovi(t);
  const order = () => ({ ...db.orders[0]!, payment: { ...db.payments[0]! } }) as never;
  const results = await Promise.all([
    // webhook RSA (mesma chamada que woovi-webhook.service faz)
    approve({ paymentId: db.payments[0]!.id, providerPaymentId: ORDER_ID, providerEventId: TX_ID, rawProviderStatus: "COMPLETED", metadata: { source: "rsa_verified_webhook" } }),
    autoReconcileWooviOrder(order(), "user_status_poll", approve),
    autoReconcileWooviOrder(order(), "user_status_poll", approve),
    wooviPaymentReconciliationService.runOnce(NOW)
  ]);
  assert.deepEqual(counts(db), { wallets: 1, rewardDeliveries: 1, gameDeliveries: 1, progress: 1 });
  assert.equal(createCreditAp.mock.callCount(), 1);
  const [webhook, pollA, pollB] = results as unknown as [{ alreadyApproved: boolean }, { kind: string; alreadyApproved?: boolean }, { kind: string; alreadyApproved?: boolean }];
  const fresh = [webhook.alreadyApproved === false, pollA.kind === "approved" && pollA.alreadyApproved === false, pollB.kind === "approved" && pollB.alreadyApproved === false];
  assert.ok(fresh.filter(Boolean).length <= 1);
});

// ---- Isolamento de erro por pedido -------------------------------------------------

function manyOrdersDb(total: number) {
  const base = seed();
  const db: Db = { ...base, orders: [], payments: [], audits: [] };
  for (let i = 0; i < total; i += 1) {
    const orderId = uid();
    const paymentId = uid();
    db.orders.push({ ...base.orders[0]!, id: orderId, orderNumber: `SU-ISO-${i}`, paymentId, createdAt: new Date(base.orders[0]!.createdAt.getTime() + i * 1000) });
    db.payments.push({ ...base.payments[0]!, id: paymentId, orderId, providerPaymentId: orderId });
  }
  return db;
}

function completedFor(woovi: ReturnType<typeof mockWoovi>) {
  woovi.mock.mockImplementation(async ({ providerPaymentId }: { providerPaymentId?: string | null }) => ({
    provider: "woovi", providerPaymentId: providerPaymentId!, providerTransactionId: `tx${providerPaymentId}`, txid: `tx${providerPaymentId}`,
    locationId: null, status: "approved", statusDetail: "COMPLETED", amountCents: 1000, currency: "BRL",
    externalReference: providerPaymentId!, pixCopiaECola: null, qrCodeImage: null, expiresAt: null,
    metadata: { correlationIDFromProvider: true }
  }) as never);
}

test("erro inesperado no primeiro de 10 pedidos nao impede os outros 9", async (t) => {
  const db = manyOrdersDb(10);
  installDb(t, db);
  completedFor(mockWoovi(t));
  const failing = db.payments[0]!.id;
  const original = ordersService.approvePaymentFromVerifiedWebhook.bind(ordersService);
  t.mock.method(ordersService, "approvePaymentFromVerifiedWebhook", async (input: Parameters<typeof original>[0]) => {
    if (input.paymentId === failing) throw new Prisma.PrismaClientKnownRequestError("check violation", { code: "P2004", clientVersion: "test" });
    return original(input);
  });
  const errors = t.mock.method(console, "error", () => {});

  const summary = await wooviPaymentReconciliationService.runOnce(NOW);
  assert.equal(summary.checked, 10);
  assert.equal(summary.errors, 1);
  assert.equal(summary.approved, 9);
  assert.equal(db.payments.filter((p) => p.status === "approved").length, 9);
  assert.equal(db.payments[0]!.status, "pending");

  const state = db.idem.find((r) => r.scope === "woovi_payment_reconcile" && r.key === db.orders[0]!.id)!;
  assert.equal(state.responseBody.lastResult, "error:P2004");
  assert.equal(state.responseBody.attempts, 1);
  assert.ok(new Date(state.responseBody.nextAttemptAt) > NOW, "pedido com erro recebe backoff");
  const logged = errors.mock.calls.find((call) => call.arguments[0] === "[woovi-reconcile] order reconciliation failed");
  assert.deepEqual(logged?.arguments[1], { orderNumber: "SU-ISO-0", orderId: db.orders[0]!.id, error: "P2004" });
  assert.doesNotMatch(JSON.stringify(errors.mock.calls), /check violation/, "mensagem bruta nao vai para o log");

  // Proxima passada logo em seguida: o pedido com erro esta em backoff, nao volta primeiro.
  const woovi = (await import("../payments/providers/woovi/woovi-pix.service.js")).wooviPixService.getPixCharge as unknown as { mock: { callCount(): number } };
  const before = woovi.mock.callCount();
  const next = await wooviPaymentReconciliationService.runOnce(new Date(NOW.getTime() + 60_000));
  assert.equal(next.checked, 0);
  assert.equal(woovi.mock.callCount(), before);
});

test("provider_failure continua encerrando a passada (sem martelar a Woovi)", async (t) => {
  const db = manyOrdersDb(3);
  installDb(t, db);
  const woovi = mockWoovi(t);
  woovi.mock.mockImplementation(async () => { throw new Error("HTTP 429"); });
  const summary = await wooviPaymentReconciliationService.runOnce(NOW);
  assert.equal(summary.checked, 1);
  assert.equal(summary.providerFailures, 1);
  assert.equal(summary.errors, 0, "falha do provider nao e erro local");
  assert.equal(woovi.mock.callCount(), 1);
  assert.equal(db.payments.filter((p) => p.status === "approved").length, 0);
});

test("falha ao salvar o backoff e registrada e o lote continua", async (t) => {
  const db = manyOrdersDb(2);
  installDb(t, db);
  completedFor(mockWoovi(t));
  const upsert = (prisma.idempotencyKey as unknown as { upsert: (args: unknown) => Promise<unknown> }).upsert;
  let calls = 0;
  Object.defineProperty(prisma.idempotencyKey, "upsert", {
    value: async (args: unknown) => {
      calls += 1;
      if (calls === 1) throw new Prisma.PrismaClientKnownRequestError("db down", { code: "P1001", clientVersion: "test" });
      return upsert(args);
    },
    configurable: true,
    writable: true
  });
  const errors = t.mock.method(console, "error", () => {});
  const summary = await wooviPaymentReconciliationService.runOnce(NOW);
  assert.equal(summary.checked, 2);
  assert.equal(summary.approved, 2);
  assert.equal(summary.stateSaveErrors, 1);
  assert.ok(errors.mock.calls.some((call) => call.arguments[0] === "[woovi-reconcile] failed to save order reconciliation state"));
});

test("webhook, polling, cron e admin aprovam pelo mesmo approvePaymentFromVerifiedWebhook", async () => {
  const { readFile } = await import("node:fs/promises");
  const read = (path: string) => readFile(new URL(path, import.meta.url), "utf8");
  const [webhook, auto, cron, admin, orders] = await Promise.all([
    read("../payments/woovi-webhook.service.ts"),
    read("./woovi-auto-reconcile.ts"),
    read("./woovi-payment-reconciliation.service.ts"),
    read("./woovi-reconciliation.service.ts"),
    read("./orders.service.ts")
  ]);
  assert.match(webhook, /ordersService\.approvePaymentFromVerifiedWebhook\(/);
  assert.match(cron, /autoReconcileWooviOrder\(order, "woovi_reconciliation_cron", \(input\) => ordersService\.approvePaymentFromVerifiedWebhook\(input\)\)/);
  assert.match(orders, /autoReconcileWooviOrder\(\s*order,\s*"user_status_poll",\s*\(input\) => this\.approvePaymentFromVerifiedWebhook\(input\)/);
  assert.match(admin, /ordersService\.approvePaymentFromVerifiedWebhook\(/);
  assert.doesNotMatch(auto, /walletTransaction\.create|gameDelivery\.create|createCreditApDeliveryTx/, "auto-reconcile nao escreve efeitos financeiros por conta propria");
});
