import assert from "node:assert/strict";
import test, { type TestContext } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { wooviReconciliationService } from "./woovi-reconciliation.service.js";

const ORDER = "SU-MUHKMCH6-HABKXG";
const AUDIT_ID = "00000000-0000-4000-8000-00000000d001";
const headers = { "content-type": "application/json", "x-admin-api-key": "suk_test" };

async function setup(t: TestContext, scope = "payments_reconcile") {
  const previous = { code: env.ADMIN_RESET_CONFIRMATION_CODE, high: env.ADMIN_HIGH_VALUE_CONFIRMATION_CODE, rate: env.ADMIN_WRITE_RATE_LIMIT_MAX };
  // Varias tentativas invalidas no mesmo teste; o limite real e coberto em rate-limit.
  env.ADMIN_WRITE_RATE_LIMIT_MAX = 1000;
  env.ADMIN_RESET_CONFIRMATION_CODE = "CONFIRMAR";
  env.ADMIN_HIGH_VALUE_CONFIRMATION_CODE = "ALTO-VALOR";
  const key = { id: "00000000-0000-0000-0000-000000000301", userId: "00000000-0000-0000-0000-000000000302", scopes: [scope], user: { id: "00000000-0000-0000-0000-000000000302", role: "ADMIN", status: "active" } };
  t.mock.method(adminApiKeyService, "findActiveBySecret", async () => key);
  t.mock.method(adminApiKeyService, "touchLastUsed", async () => key);
  const audits: unknown[] = [];
  const original = Object.getOwnPropertyDescriptor(prisma.paymentAuditLog, "create");
  Object.defineProperty(prisma.paymentAuditLog, "create", { value: async (args: { data: unknown }) => { audits.push(args.data); return args.data; }, configurable: true, writable: true });
  t.mock.method(wooviReconciliationService, "findOrder", async () => ({ id: "o", orderNumber: ORDER, rewardAmount: 1000, payment: {} }));
  const normal = t.mock.method(wooviReconciliationService, "reconcileNormal", async () => ({ alreadyApproved: false }));
  const manual = t.mock.method(wooviReconciliationService, "reconcileManualDelivery", async () => ({ alreadyApproved: false, gameDeliveryCreated: false }));
  const candidates = t.mock.method(wooviReconciliationService, "listManualCreditCandidates", async () => ({ candidates: [] }));
  const app = await buildApp();
  t.after(async () => {
    await app.close();
    if (original) Object.defineProperty(prisma.paymentAuditLog, "create", original);
    else delete (prisma.paymentAuditLog as unknown as Record<string, unknown>).create;
    env.ADMIN_RESET_CONFIRMATION_CODE = previous.code;
    env.ADMIN_HIGH_VALUE_CONFIRMATION_CODE = previous.high;
    env.ADMIN_WRITE_RATE_LIMIT_MAX = previous.rate;
  });
  return { app, normal, manual, candidates, audits };
}

const manualPayload = {
  expectedTransactionId: "78c6087dc9a049f89a86bae60a3d7aaa",
  manualCreditAuditId: AUDIT_ID,
  confirmOrderNumber: ORDER,
  acknowledgement: "AP_ALREADY_CREDITED_MANUALLY",
  confirmationCode: "CONFIRMAR",
  highValueConfirmationCode: "ALTO-VALOR"
};

test("rotas de reconciliacao exigem API key", async (t) => {
  const app = await buildApp();
  t.after(() => app.close());
  for (const url of [`/admin/orders/${ORDER}/reconcile`, `/admin/orders/${ORDER}/reconcile-manual-delivery`]) {
    const response = await app.inject({ method: "POST", url, headers: { "content-type": "application/json" }, payload: {} });
    assert.equal(response.statusCode, 401);
  }
});

test("scope somente-leitura orders_read nao reconcilia", async (t) => {
  const { app, normal, manual } = await setup(t, "orders_read");
  const response = await app.inject({ method: "POST", url: `/admin/orders/${ORDER}/reconcile-manual-delivery`, headers, payload: manualPayload });
  assert.equal(response.statusCode, 403);
  const normalResponse = await app.inject({ method: "POST", url: `/admin/orders/${ORDER}/reconcile`, headers, payload: { expectedTransactionId: "abc", confirmationCode: "CONFIRMAR" } });
  assert.equal(normalResponse.statusCode, 403);
  assert.equal(normal.mock.callCount() + manual.mock.callCount(), 0);
});

test("reconcile normal exige confirmationCode valido", async (t) => {
  const { app, normal, audits } = await setup(t);
  const bad = await app.inject({ method: "POST", url: `/admin/orders/${ORDER}/reconcile`, headers, payload: { expectedTransactionId: "abc", confirmationCode: "errado" } });
  assert.equal(bad.statusCode, 403);
  assert.equal(normal.mock.callCount(), 0);
  assert.equal(audits.length, 1);

  const ok = await app.inject({ method: "POST", url: `/admin/orders/${ORDER}/reconcile`, headers, payload: { expectedTransactionId: "abc", confirmationCode: "CONFIRMAR" } });
  assert.equal(ok.statusCode, 200);
  assert.equal(normal.mock.callCount(), 1);
  assert.equal(normal.mock.calls[0]!.arguments[0]!.orderNumber, ORDER);
});

test("reconcile-manual-delivery exige confirmacao forte completa", async (t) => {
  const { app, manual } = await setup(t);
  for (const [field, value, status] of [
    ["acknowledgement", undefined, 400],
    ["acknowledgement", "yes", 400],
    ["manualCreditAuditId", undefined, 400],
    ["highValueConfirmationCode", undefined, 400],
    ["highValueConfirmationCode", "errado", 403],
    ["confirmationCode", "errado", 403],
    ["confirmOrderNumber", "SU-OUTRO", 400]
  ] as const) {
    const payload: Record<string, unknown> = { ...manualPayload };
    if (value === undefined) delete payload[field];
    else payload[field] = value;
    const response = await app.inject({ method: "POST", url: `/admin/orders/${ORDER}/reconcile-manual-delivery`, headers, payload });
    assert.equal(response.statusCode, status, `${field}=${String(value)}`);
  }
  assert.equal(manual.mock.callCount(), 0);

  // alreadyDelivered:true solto nao e aceito (schema strict).
  const loose = await app.inject({ method: "POST", url: `/admin/orders/${ORDER}/reconcile-manual-delivery`, headers, payload: { alreadyDelivered: true, confirmationCode: "CONFIRMAR" } });
  assert.equal(loose.statusCode, 400);

  const ok = await app.inject({ method: "POST", url: `/admin/orders/${ORDER}/reconcile-manual-delivery`, headers, payload: manualPayload });
  assert.equal(ok.statusCode, 200);
  assert.equal(manual.mock.callCount(), 1);
  assert.equal(manual.mock.calls[0]!.arguments[0]!.manualCreditAuditId, AUDIT_ID);
});

test("candidatas de credito manual e leitura com o scope de reconciliacao", async (t) => {
  const { app, candidates } = await setup(t);
  const response = await app.inject({ method: "GET", url: `/admin/orders/${ORDER}/manual-credit-candidates`, headers: { "x-admin-api-key": "suk_test" } });
  assert.equal(response.statusCode, 200);
  assert.equal(candidates.mock.callCount(), 1);
});
