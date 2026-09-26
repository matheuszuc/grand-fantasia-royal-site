import assert from "node:assert/strict";
import test from "node:test";

import { env } from "../../config/env.js";
import { ordersService } from "./orders.service.js";
import { autoReconcileWooviOrder, AUTO_APPROVE_BLOCKED_EVENT } from "./woovi-auto-reconcile.js";
import {
  registerWooviPaymentReconciliationCron,
  wooviPaymentReconciliationService
} from "./woovi-payment-reconciliation.service.js";
import { installDb, mockWoovi, ORDER_ID, seed, TX_ID, type Db } from "./woovi-test-support.js";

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
