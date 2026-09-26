import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";
import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import type { PixCharge } from "../payments/payment-provider.types.js";
import { userRewardCycleService } from "../rewards/reward-cycle.service.js";
import {
  ADMIN_RECONCILED_MANUAL_EVENT,
  MANUAL_CREDIT_CLAIM_SCOPE,
  wooviReconciliationService
} from "./woovi-reconciliation.service.js";

// ---------------------------------------------------------------------------
// Banco em memoria: cada $transaction roda serializado (emula o FOR UPDATE das
// linhas payment/order) e faz rollback completo se lancar. Unique de
// idempotency_keys(scope,key), wallet/reward idempotencyKey e P2002 reais.
// ---------------------------------------------------------------------------
type Row = Record<string, any>;
type Db = {
  orders: Row[]; payments: Row[]; users: Row[]; gameAccounts: Row[]; audits: Row[]; idem: Row[];
  wallets: Row[]; rewardDeliveries: Row[]; gameDeliveries: Row[]; progress: Row[];
};

const USER_ID = "00000000-0000-4000-8000-00000000a001";
const ORDER_ID = "d5907404-1e72-47ca-8ba2-a9a5ecf811ec";
const PAYMENT_ID = "00000000-0000-4000-8000-00000000b001";
const OTHER_ORDER_ID = "00000000-0000-4000-8000-00000000c001";
const TX_ID = "78c6087dc9a049f89a86bae60a3d7aaa";
const ORDER_CREATED = new Date("2026-09-25T20:00:00Z");
const AUDIT_ID = "00000000-0000-4000-8000-00000000d001";

let seq = 0;
const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
const unique = (message: string) => new Prisma.PrismaClientKnownRequestError(message, { code: "P2002", clientVersion: "test" });

function seed(): Db {
  const order = { id: ORDER_ID, orderNumber: "SU-MUHKMCH6-HABKXG", userId: USER_ID, status: "pending_payment", amountCents: 1000, currency: "BRL", rewardAmount: 1000, rewardType: "ROYAL_COIN", createdAt: ORDER_CREATED, expiresAt: null, metadata: null, paidAt: null, paymentId: PAYMENT_ID };
  const payment = { id: PAYMENT_ID, orderId: ORDER_ID, userId: USER_ID, provider: "woovi", status: "pending", amountCents: 1000, currency: "BRL", providerPaymentId: ORDER_ID, providerTxid: null, providerEventId: null, rawProviderStatus: null, providerPayloadHash: null, approvedAt: null };
  const otherOrder = { ...order, id: OTHER_ORDER_ID, orderNumber: "SU-OTHER-ORDER", paymentId: "00000000-0000-4000-8000-00000000b002" };
  return {
    orders: [order, otherOrder],
    payments: [payment, { ...payment, id: "00000000-0000-4000-8000-00000000b002", orderId: OTHER_ORDER_ID, providerPaymentId: OTHER_ORDER_ID }],
    users: [{ id: USER_ID, status: "active", emailVerifiedAt: new Date("2026-01-01") }],
    gameAccounts: [{ userId: USER_ID, status: "linked", gameLogin: "haya" }],
    audits: [{ id: AUDIT_ID, eventType: "ADMIN_GAME_CREDIT_AP", success: true, metadata: { accountName: "haya", apAmount: 1000 }, createdAt: new Date("2026-09-25T23:53:40.309Z") }],
    idem: [], wallets: [], rewardDeliveries: [], gameDeliveries: [], progress: []
  };
}

function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value && typeof value === "object" && !(value instanceof Date)) {
      if ("in" in value) return (value.in as unknown[]).includes(row[key]);
      if ("gte" in value) return row[key] >= value.gte;
      if ("not" in value) return row[key] !== value.not;
      return matches(row[key] ?? {}, value);
    }
    return row[key] === value;
  });
}

function installDb(t: TestContext, db: Db) {
  const withPayment = (order: Row | undefined) => order && { ...order, payment: db.payments.find((p) => p.orderId === order.id) ?? null };
  const client: Row = {
    $queryRaw: async () => [],
    $executeRaw: async () => 0,
    order: {
      findUnique: async ({ where }: Row) => withPayment(db.orders.find((o) => matches(o, where))) ?? null,
      update: async ({ where, data }: Row) => Object.assign(db.orders.find((o) => o.id === where.id)!, data)
    },
    payment: {
      findUnique: async ({ where }: Row) => {
        const payment = db.payments.find((p) => p.id === where.id);
        return payment ? { ...payment, order: { ...db.orders.find((o) => o.id === payment.orderId) } } : null;
      },
      findUniqueOrThrow: async (args: Row) => (await client.payment.findUnique(args)) ?? Promise.reject(new Error("not found")),
      update: async ({ where, data }: Row) => ({ ...Object.assign(db.payments.find((p) => p.id === where.id)!, data) })
    },
    user: { findUnique: async ({ where }: Row) => db.users.find((u) => u.id === where.id) ?? null },
    gameAccount: { findFirst: async ({ where }: Row) => db.gameAccounts.find((g) => matches(g, where)) ?? null },
    paymentAuditLog: {
      findUnique: async ({ where }: Row) => db.audits.find((a) => a.id === where.id) ?? null,
      findMany: async ({ where }: Row) => db.audits.filter((a) => matches(a, where)),
      create: async ({ data }: Row) => { const row = { id: uid(), createdAt: new Date(), ...data }; db.audits.push(row); return row; },
      createMany: async ({ data }: Row) => { for (const row of data) db.audits.push({ id: uid(), createdAt: new Date(), ...row }); return { count: data.length }; }
    },
    idempotencyKey: {
      findUnique: async ({ where }: Row) => db.idem.find((r) => r.scope === where.scope_key.scope && r.key === where.scope_key.key) ?? null,
      findMany: async ({ where }: Row) => db.idem.filter((r) => r.scope === where.scope && where.key.in.includes(r.key)),
      create: async ({ data }: Row) => {
        if (db.idem.some((r) => r.scope === data.scope && r.key === data.key)) throw unique("idempotency_keys");
        db.idem.push({ ...data }); return data;
      }
    },
    walletTransaction: {
      create: async ({ data }: Row) => {
        if (db.wallets.some((w) => w.idempotencyKey === data.idempotencyKey)) throw unique("wallet");
        const row = { id: uid(), ...data }; db.wallets.push(row); return row;
      },
      update: async ({ where, data }: Row) => Object.assign(db.wallets.find((w) => w.id === where.id)!, data)
    },
    rewardDelivery: {
      create: async ({ data }: Row) => {
        if (db.rewardDeliveries.some((r) => r.idempotencyKey === data.idempotencyKey)) throw unique("reward");
        const row = { id: uid(), ...data }; db.rewardDeliveries.push(row); return row;
      }
    }
  };

  let chain: Promise<unknown> = Promise.resolve();
  const transaction = (callback: (tx: unknown) => Promise<unknown>) => {
    const run = chain.then(async () => {
      const snapshot = structuredClone(db);
      try {
        return await callback(client);
      } catch (error) {
        Object.assign(db, snapshot);
        throw error;
      }
    });
    chain = run.catch(() => undefined);
    return run;
  };

  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const key of [...Object.keys(client), "$transaction"]) {
    originals.set(key, Object.getOwnPropertyDescriptor(prisma, key));
    Object.defineProperty(prisma, key, { value: key === "$transaction" ? transaction : client[key], configurable: true, writable: true });
  }
  t.after(() => {
    for (const [key, descriptor] of originals) {
      if (descriptor) Object.defineProperty(prisma, key, descriptor);
      else delete (prisma as Row)[key];
    }
  });

  t.mock.method(userRewardCycleService, "addProgressFromPaymentTx", async (_tx: unknown, input: Row) => {
    if (db.progress.some((p) => p.walletTransactionId === input.walletTransactionId)) return { created: false };
    db.progress.push({ ...input }); return { created: true };
  });
  const createCreditAp = t.mock.method(gameDeliveryService, "createCreditApDeliveryTx", async (_tx: unknown, input: Row) => {
    const row = { id: uid(), status: "pending", type: "CREDIT_AP", ...input }; db.gameDeliveries.push(row); return row;
  });
  const processDelivery = t.mock.method(gameDeliveryService, "processDeliveryById", async () => undefined);
  return { createCreditAp, processDelivery };
}

type WooviOverrides = Partial<PixCharge> & { correlationIDFromProvider?: boolean };
const wooviMocks = new WeakMap<TestContext, { overrides: WooviOverrides; mock: ReturnType<typeof installWooviMock> }>();

function installWooviMock(t: TestContext, state: { overrides: WooviOverrides }) {
  t.mock.method(wooviPixService, "isEnabled", () => true);
  return t.mock.method(wooviPixService, "getPixCharge", async () => {
    const { correlationIDFromProvider = true, ...charge } = state.overrides;
    return {
      provider: "woovi", providerPaymentId: ORDER_ID, providerTransactionId: TX_ID, txid: TX_ID, locationId: null,
      status: "approved", statusDetail: "COMPLETED", amountCents: 1000, currency: "BRL", externalReference: ORDER_ID,
      pixCopiaECola: null, qrCodeImage: null, expiresAt: null,
      metadata: { correlationID: ORDER_ID, transactionID: TX_ID, correlationIDFromProvider },
      ...charge
    } as PixCharge;
  });
}

// Uma unica instancia de mock por teste; chamadas seguintes so trocam a resposta.
function mockWoovi(t: TestContext, overrides: WooviOverrides = {}) {
  const existing = wooviMocks.get(t);
  if (existing) {
    existing.overrides = overrides;
    return existing.mock;
  }
  const state = { overrides, mock: undefined as unknown as ReturnType<typeof installWooviMock> };
  state.mock = installWooviMock(t, state);
  wooviMocks.set(t, state);
  return state.mock;
}

const actor = { actorId: "admin-1", requestInfo: { requestId: "req-1" } };
const manualInput = { orderNumber: "SU-MUHKMCH6-HABKXG", expectedTransactionId: TX_ID, manualCreditAuditId: AUDIT_ID, ...actor };
const normalInput = { orderNumber: "SU-MUHKMCH6-HABKXG", expectedTransactionId: TX_ID, ...actor };
const isConflict = (pattern: RegExp) => (error: unknown) => error instanceof AppError && error.statusCode === 409 && pattern.test(error.message);

function assertUntouched(db: Db) {
  assert.equal(db.payments[0]!.status, "pending");
  assert.equal(db.orders[0]!.status, "pending_payment");
  assert.equal(db.wallets.length, 0);
  assert.equal(db.rewardDeliveries.length, 0);
  assert.equal(db.gameDeliveries.length, 0);
  assert.equal(db.progress.length, 0);
}

// A/B/C/D + identidade: qualquer divergencia da Woovi falha fechada, nos dois caminhos.
for (const [label, overrides, reason] of [
  ["A. Woovi ACTIVE", { status: "pending", statusDetail: "ACTIVE" }, /status_active/],
  ["B. Woovi EXPIRED", { status: "expired", statusDetail: "EXPIRED" }, /status_expired/],
  ["C. valor divergente", { amountCents: 999 }, /amount_mismatch/],
  ["D. transactionID divergente", { txid: "ffffffffffffffffffffffffffffffff" }, /transaction_mismatch/],
  ["correlationID nao ecoado pela Woovi", { correlationIDFromProvider: false }, /correlation_mismatch/],
  ["correlationID de outro pedido", { providerPaymentId: OTHER_ORDER_ID }, /correlation_mismatch/],
  ["moeda divergente", { currency: "USD" }, /currency_mismatch/]
] as const) {
  test(`${label} => nao aprova (normal e manual)`, async (t) => {
    const db = seed();
    installDb(t, db);
    db.audits = []; // sem credito manual candidato: o normal chega na verificacao Woovi
    mockWoovi(t, overrides);
    await assert.rejects(() => wooviReconciliationService.reconcileNormal(normalInput), isConflict(reason));
    assertUntouched(db);

    Object.assign(db, seed());
    await assert.rejects(() => wooviReconciliationService.reconcileManualDelivery(manualInput), isConflict(reason));
    assertUntouched(db);
    assert.equal(db.idem.length, 0, "auditoria nao e consumida");
  });
}

test("E. COMPLETED normal => fluxo oficial completo (carteira, RewardDelivery, GameDelivery, Escala)", async (t) => {
  const db = seed();
  db.audits = [];
  db.orders[0]!.orderNumber = "SU-MU9TZ7F0-YWJUZ8";
  const { createCreditAp, processDelivery } = installDb(t, db);
  mockWoovi(t);

  const result = await wooviReconciliationService.reconcileNormal({ ...normalInput, orderNumber: "SU-MU9TZ7F0-YWJUZ8" });
  assert.equal(result.alreadyApproved, false);
  assert.equal(db.payments[0]!.status, "approved");
  assert.equal(db.orders[0]!.status, "paid");
  assert.equal(db.wallets.length, 1);
  assert.equal(db.wallets[0]!.type, "credit_purchase");
  assert.equal(db.rewardDeliveries[0]!.status, "pending");
  assert.equal(createCreditAp.mock.callCount(), 1);
  assert.equal(createCreditAp.mock.calls[0]!.arguments[1]!.apAmount, 1000);
  assert.equal(processDelivery.mock.callCount(), 1);
  assert.equal(db.progress.length, 1);
  assert.equal(db.progress[0]!.amountUp, 1000);
  assert.ok(db.audits.some((a) => a.eventType === "ADMIN_WOOVI_PAYMENT_RECONCILED" && a.success));

  // replay: nada novo
  const again = await wooviReconciliationService.reconcileNormal({ ...normalInput, orderNumber: "SU-MU9TZ7F0-YWJUZ8" });
  assert.equal(again.alreadyApproved, true);
  assert.equal(createCreditAp.mock.callCount(), 1);
  assert.equal(db.wallets.length, 1);
});

test("normal recusa quando existe credito manual compativel (protege haya/drugdrug de AP em dobro)", async (t) => {
  const db = seed();
  const { createCreditAp } = installDb(t, db);
  const woovi = mockWoovi(t);
  await assert.rejects(() => wooviReconciliationService.reconcileNormal(normalInput), isConflict(/credito manual/));
  assertUntouched(db);
  assert.equal(createCreditAp.mock.callCount(), 0);
  assert.equal(woovi.mock.callCount(), 0);

  // Reconhecimento explicito de que a auditoria nao e deste pedido libera o fluxo normal.
  await wooviReconciliationService.reconcileNormal({ ...normalInput, acknowledgedManualCreditAuditIds: [AUDIT_ID] });
  assert.equal(createCreditAp.mock.callCount(), 1);
});

test("F. COMPLETED + entrega manual valida => pago, carteira, RewardDelivery terminal, Escala e ZERO GameDelivery", async (t) => {
  const db = seed();
  const { createCreditAp, processDelivery } = installDb(t, db);
  mockWoovi(t);

  const result = await wooviReconciliationService.reconcileManualDelivery(manualInput);
  assert.equal(result.alreadyApproved, false);
  assert.equal(db.payments[0]!.status, "approved");
  assert.ok(db.payments[0]!.approvedAt instanceof Date);
  assert.equal(db.payments[0]!.providerTxid, TX_ID);
  assert.equal(db.orders[0]!.status, "paid");
  assert.ok(db.orders[0]!.paidAt instanceof Date);
  assert.deepEqual(
    db.wallets.map((w) => [w.type, w.status, w.amount, w.currencyType, w.idempotencyKey]),
    [["credit_purchase", "posted", 1000, "ROYAL_COIN", `wallet_credit:${PAYMENT_ID}`]]
  );
  assert.equal(db.rewardDeliveries.length, 1);
  assert.equal(db.rewardDeliveries[0]!.status, "delivered");
  assert.ok(db.rewardDeliveries[0]!.deliveredAt instanceof Date);
  assert.equal(db.progress.length, 1);
  assert.equal(db.progress[0]!.amountUp, 1000);
  assert.equal(db.gameDeliveries.length, 0);
  assert.equal(createCreditAp.mock.callCount(), 0);
  assert.equal(processDelivery.mock.callCount(), 0);

  const event = db.audits.find((a) => a.eventType === ADMIN_RECONCILED_MANUAL_EVENT && a.success);
  assert.equal(event?.metadata.deliveryMode, "manual_precredited");
  assert.equal(event?.metadata.manualCreditAuditId, AUDIT_ID);
  assert.doesNotMatch(JSON.stringify(db.audits), /WOOVI_APP_ID|authorization|appId/i);
  assert.deepEqual(db.idem.map((r) => [r.scope, r.key, r.responseBody.orderId, r.expiresAt]), [[MANUAL_CREDIT_CLAIM_SCOPE, AUDIT_ID, ORDER_ID, null]]);
});

for (const [label, mutate, reason] of [
  ["G. manualCreditAuditId inexistente", (db: Db) => { db.audits = []; }, /nao encontrada/],
  ["H. audit nao e ADMIN_GAME_CREDIT_AP", (db: Db) => { db.audits[0]!.eventType = "ADMIN_GAME_SEND_ITEM"; }, /nao e ADMIN_GAME_CREDIT_AP/],
  ["I. audit success=false", (db: Db) => { db.audits[0]!.success = false; }, /nao foi bem-sucedida/],
  ["J. accountName divergente", (db: Db) => { db.audits[0]!.metadata.accountName = "drugdrug"; }, /Conta da auditoria/],
  ["K. apAmount divergente", (db: Db) => { db.audits[0]!.metadata.apAmount = 5300; }, /AP da auditoria/],
  ["audit anterior ao pedido", (db: Db) => { db.audits[0]!.createdAt = new Date("2026-09-24T00:00:00Z"); }, /fora da janela/],
  ["usuario sem conta do jogo vinculada", (db: Db) => { db.gameAccounts = []; }, /sem conta do jogo/],
  ["usuario suspenso", (db: Db) => { db.users[0]!.status = "suspended"; }, /bloqueado/],
  ["pagamento ja aprovado pelo fluxo normal", (db: Db) => { db.payments[0]!.status = "approved"; }, /ja aprovado/]
] as const) {
  test(`${label} => falha fechada sem efeitos`, async (t) => {
    const db = seed();
    mutate(db);
    installDb(t, db);
    mockWoovi(t);
    await assert.rejects(() => wooviReconciliationService.reconcileManualDelivery(manualInput), isConflict(reason));
    assert.equal(db.wallets.length, 0);
    assert.equal(db.rewardDeliveries.length, 0);
    assert.equal(db.progress.length, 0);
    assert.equal(db.gameDeliveries.length, 0);
    assert.equal(db.idem.length, 0);
    assert.ok(db.audits.some((a) => a.eventType === ADMIN_RECONCILED_MANUAL_EVENT && a.success === false), "falha auditada");
  });
}

test("L. replay da reconciliacao manual nao duplica absolutamente nada", async (t) => {
  const db = seed();
  installDb(t, db);
  const woovi = mockWoovi(t);
  await wooviReconciliationService.reconcileManualDelivery(manualInput);
  const snapshot = JSON.stringify({ ...db, audits: undefined });
  const replay = await wooviReconciliationService.reconcileManualDelivery(manualInput);
  assert.equal(replay.alreadyApproved, true);
  assert.equal(JSON.stringify({ ...db, audits: undefined }), snapshot);
  assert.equal(woovi.mock.callCount(), 1, "replay nem consulta a Woovi");

  // Depois do manual, o normal tambem e no-op (payment approved).
  const normal = await wooviReconciliationService.reconcileNormal(normalInput);
  assert.equal(normal.alreadyApproved, true);
  assert.equal(db.gameDeliveries.length, 0);
});

test("a mesma auditoria nao reconcilia um segundo pedido", async (t) => {
  const db = seed();
  installDb(t, db);
  mockWoovi(t);
  await wooviReconciliationService.reconcileManualDelivery(manualInput);

  mockWoovi(t, { providerPaymentId: OTHER_ORDER_ID });
  await assert.rejects(
    () => wooviReconciliationService.reconcileManualDelivery({ ...manualInput, orderNumber: "SU-OTHER-ORDER" }),
    isConflict(/outro pedido/)
  );
  assert.equal(db.payments[1]!.status, "pending");
  assert.equal(db.wallets.length, 1);
});

test("M. dois requests concorrentes: somente um efetiva", async (t) => {
  const db = seed();
  installDb(t, db);
  mockWoovi(t);
  const results = await Promise.allSettled([
    wooviReconciliationService.reconcileManualDelivery(manualInput),
    wooviReconciliationService.reconcileManualDelivery(manualInput)
  ]);
  const fulfilled = results.filter((r): r is PromiseFulfilledResult<Awaited<ReturnType<typeof wooviReconciliationService.reconcileManualDelivery>>> => r.status === "fulfilled");
  assert.equal(fulfilled.filter((r) => !r.value.alreadyApproved).length, 1);
  assert.equal(db.wallets.length, 1);
  assert.equal(db.rewardDeliveries.length, 1);
  assert.equal(db.progress.length, 1);
  assert.equal(db.idem.length, 1);
  assert.equal(db.gameDeliveries.length, 0);
});

test("M. manual e normal concorrentes nunca somam AP extra", async (t) => {
  const db = seed();
  const { createCreditAp } = installDb(t, db);
  mockWoovi(t);
  await Promise.allSettled([
    wooviReconciliationService.reconcileManualDelivery(manualInput),
    wooviReconciliationService.reconcileNormal({ ...normalInput, acknowledgedManualCreditAuditIds: [AUDIT_ID] })
  ]);
  assert.equal(db.wallets.length, 1);
  assert.equal(db.progress.length, 1);
  assert.equal(db.rewardDeliveries.length, 1);
  // Exatamente um caminho entregou: ou GameDelivery (normal) ou RewardDelivery terminal (manual).
  assert.equal(createCreditAp.mock.callCount(), db.gameDeliveries.length);
  assert.equal(db.gameDeliveries.length + db.rewardDeliveries.filter((r) => r.status === "delivered").length, 1);
});

test("candidatas: lista somente creditos manuais da conta vinculada, apos o pedido, marcando os ja usados", async (t) => {
  const db = seed();
  db.audits.push(
    { id: uid(), eventType: "ADMIN_GAME_CREDIT_AP", success: true, metadata: { accountName: "drugdrug", apAmount: 1000 }, createdAt: new Date("2026-09-26") },
    { id: uid(), eventType: "ADMIN_GAME_CREDIT_AP", success: true, metadata: { accountName: "HAYA", apAmount: 500 }, createdAt: new Date("2026-09-26") }
  );
  installDb(t, db);
  const list = await wooviReconciliationService.listManualCreditCandidates("SU-MUHKMCH6-HABKXG");
  assert.equal(list.gameLogin, "haya");
  assert.deepEqual(list.candidates.map((c) => [c.accountName, c.apAmount, c.matchesRewardAmount, c.claimedByOrderId]), [
    ["haya", 1000, true, null],
    ["HAYA", 500, false, null]
  ]);
});

test("inspect consulta a Woovi sem escrever nada", async (t) => {
  const db = seed();
  installDb(t, db);
  mockWoovi(t, { status: "pending", statusDetail: "ACTIVE" });
  const before = JSON.stringify(db);
  const view = await wooviReconciliationService.inspect("SU-MUHKMCH6-HABKXG");
  assert.equal(view.woovi?.status, "ACTIVE");
  assert.equal(view.woovi?.transactionID, TX_ID);
  assert.equal(view.local.gameLogin, "haya");
  assert.equal(JSON.stringify(db), before);
});
