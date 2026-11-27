import type { TestContext } from "node:test";
import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { wooviPixService } from "../payments/providers/woovi/woovi-pix.service.js";
import type { PixCharge } from "../payments/payment-provider.types.js";
import { userRewardCycleService } from "../rewards/reward-cycle.service.js";

// Suporte de TESTE (nao importado pelo codigo de producao): banco em memoria
// transacional para os fluxos de reconciliacao Woovi.

// ---------------------------------------------------------------------------
// Banco em memoria: cada $transaction roda serializado (emula o FOR UPDATE das
// linhas payment/order) e faz rollback completo se lancar. Unique de
// idempotency_keys(scope,key), wallet/reward idempotencyKey e P2002 reais.
// ---------------------------------------------------------------------------
export type Row = Record<string, any>;
export type Db = {
  orders: Row[]; payments: Row[]; users: Row[]; gameAccounts: Row[]; audits: Row[]; idem: Row[];
  wallets: Row[]; rewardDeliveries: Row[]; gameDeliveries: Row[]; progress: Row[];
};

export const USER_ID = "00000000-0000-4000-8000-00000000a001";
export const ORDER_ID = "d5907404-1e72-47ca-8ba2-a9a5ecf811ec";
export const PAYMENT_ID = "00000000-0000-4000-8000-00000000b001";
export const OTHER_ORDER_ID = "00000000-0000-4000-8000-00000000c001";
export const TX_ID = "78c6087dc9a049f89a86bae60a3d7aaa";
export const ORDER_CREATED = new Date("2026-09-25T20:00:00Z");
export const AUDIT_ID = "00000000-0000-4000-8000-00000000d001";

let seq = 0;
export const uid = () => `00000000-0000-4000-8000-${String(++seq).padStart(12, "0")}`;
export const unique = (message: string) => new Prisma.PrismaClientKnownRequestError(message, { code: "P2002", clientVersion: "test" });

export function seed(): Db {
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

export function matches(row: Row, where: Row = {}): boolean {
  return Object.entries(where).every(([key, value]) => {
    if (value && typeof value === "object" && !(value instanceof Date)) {
      if ("in" in value) return (value.in as unknown[]).includes(row[key]);
      if ("gte" in value || "lte" in value) return (!("gte" in value) || row[key] >= value.gte) && (!("lte" in value) || row[key] <= value.lte);
      if ("not" in value) return row[key] !== value.not;
      return matches(row[key] ?? {}, value);
    }
    return row[key] === value;
  });
}

export function installDb(t: TestContext, db: Db) {
  const withPayment = (order: Row | undefined) => order && { ...order, payment: db.payments.find((p) => p.orderId === order.id) ?? null };
  const client: Row = {
    // Consulta SQL da trava de credito manual (manual-credit-guard): conta filtrada por
    // lower(btrim(accountName)), sem limite. Locks/FOR UPDATE retornam vazio.
    $queryRaw: async (strings: TemplateStringsArray, ...values: unknown[]) => {
      const sql = strings.join("?");
      if (sql.includes("LEFT JOIN idempotency_keys AS retry")) {
        const [scope, premium, minCreatedAt, maxCreatedAt, now, limit] = values as [string, string, Date, Date, string, number];
        return db.orders
          .filter((order) => {
            const payment = db.payments.find((row) => row.id === order.paymentId);
            const state = db.idem.find((row) => row.scope === scope && row.key === order.id);
            return order.rewardType !== premium && ["pending_payment", "expired"].includes(order.status)
              && order.createdAt >= minCreatedAt && order.createdAt <= maxCreatedAt
              && payment?.provider === "woovi" && ["pending", "processing", "expired"].includes(payment.status)
              && (payment.providerPaymentId || payment.providerTxid)
              && (state?.responseBody?.nextAttemptAt ?? "") <= now;
          })
          .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
          .slice(0, limit)
          .map(({ id }) => ({ id }));
      }
      if (!sql.includes("payment_audit_logs")) return [];
      const [eventType, createdAt, login] = values as [string, Date, string];
      return db.audits
        .filter((a) => a.eventType === eventType && a.success === true && a.createdAt >= createdAt
          && String(a.metadata?.accountName ?? "").trim().toLowerCase() === login)
        .sort((x, y) => x.createdAt - y.createdAt || String(x.id).localeCompare(String(y.id)))
        .map((a) => ({ id: a.id, metadata: a.metadata, createdAt: a.createdAt }));
    },
    $executeRaw: async () => 0,
    order: {
      findMany: async ({ where }: Row) => db.orders
        .filter((order) => matches(order, where))
        .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
        .map(withPayment),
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
      findFirst: async ({ where }: Row) => db.audits.find((a) => matches(a, where)) ?? null,
      create: async ({ data }: Row) => { const row = { id: uid(), createdAt: new Date(), ...data }; db.audits.push(row); return row; },
      createMany: async ({ data }: Row) => { for (const row of data) db.audits.push({ id: uid(), createdAt: new Date(), ...row }); return { count: data.length }; }
    },
    idempotencyKey: {
      findUnique: async ({ where }: Row) => db.idem.find((r) => r.scope === where.scope_key.scope && r.key === where.scope_key.key) ?? null,
      findMany: async ({ where }: Row) => db.idem.filter((r) => r.scope === where.scope && where.key.in.includes(r.key)),
      upsert: async ({ where, create, update }: Row) => {
        const row = db.idem.find((r) => r.scope === where.scope_key.scope && r.key === where.scope_key.key);
        if (row) return Object.assign(row, update);
        db.idem.push({ ...create }); return create;
      },
      updateMany: async ({ where, data }: Row) => {
        const rows = db.idem.filter((r) => r.scope === where.scope && r.key === where.key
          && (where.requestHash === undefined || r.requestHash === where.requestHash)
          && (!where.OR || r.lockedUntil === null || r.lockedUntil <= new Date()));
        rows.forEach((r) => Object.assign(r, data));
        return { count: rows.length };
      },
      create: async ({ data }: Row) => {
        if (db.idem.some((r) => r.scope === data.scope && r.key === data.key)) throw unique("idempotency_keys");
        db.idem.push({ ...data }); return data;
      },
      createMany: async ({ data, skipDuplicates }: Row) => {
        let count = 0;
        for (const item of data) {
          if (db.idem.some((r) => r.scope === item.scope && r.key === item.key)) {
            if (skipDuplicates) continue;
            throw unique("idempotency_keys");
          }
          db.idem.push({ ...item });
          count += 1;
        }
        return { count };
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

export type WooviOverrides = Partial<PixCharge> & { correlationIDFromProvider?: boolean };
export const wooviMocks = new WeakMap<TestContext, { overrides: WooviOverrides; mock: ReturnType<typeof installWooviMock> }>();

export function installWooviMock(t: TestContext, state: { overrides: WooviOverrides }) {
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
export function mockWoovi(t: TestContext, overrides: WooviOverrides = {}) {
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
