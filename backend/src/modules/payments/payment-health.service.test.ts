import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { buildPaymentHealth } from "./payment-health.service.js";

const emptyMetrics = {
  pendingPayments: 0,
  recentFailures: 0,
  lastChargeAt: null,
  lastWebhookAt: null,
  lastPaidAt: null,
  recentProviders: [],
  interLastChargeAt: null,
  interLastReconciliationAt: null,
  interLastFailureAt: null
};

function config(overrides: Record<string, unknown> = {}) {
  return {
    NODE_ENV: "development",
    PAYMENT_PROVIDER: "asaas",
    ASAAS_ACCESS_TOKEN: "configured",
    ASAAS_ENV: "sandbox",
    ASAAS_WEBHOOK_TOKEN: "configured",
    INTER_CLIENT_ID: undefined,
    INTER_CLIENT_SECRET: undefined,
    INTER_CERT_PATH: undefined,
    INTER_KEY_PATH: undefined,
    INTER_PIX_KEY: undefined,
    INTER_BASE_URL: "https://cdpj-sandbox.partners.uatinter.co",
    INTER_WEBHOOK_URL: undefined,
    INTER_WEBHOOK_SECRET: undefined,
    ...overrides
  } as Parameters<typeof buildPaymentHealth>[0];
}

test("Asaas ativo e Inter ausente não gera erro geral", () => {
  const health = buildPaymentHealth(config(), { ...emptyMetrics, lastWebhookAt: new Date() });
  assert.equal(health.activeProvider, "ASAAS");
  assert.equal(health.overallStatus, "OK");
  assert.equal(health.inter.overallStatus, "NOT_CONFIGURED");
  assert.equal(health.inter.configured, false);
});

test("Inter ativo sem credenciais gera erro", () => {
  const health = buildPaymentHealth(config({ PAYMENT_PROVIDER: "inter" }), emptyMetrics);
  assert.equal(health.activeProvider, "INTER");
  assert.equal(health.overallStatus, "ERROR");
  assert.equal(health.inter.oauthStatus, "NOT_CONFIGURED");
  assert.equal(health.inter.certificateStatus, "NOT_CONFIGURED");
});

test("resposta usa somente flags e não inclui valores secretos", () => {
  const clientSecret = "do-not-return-client-secret";
  const accessToken = "do-not-return-access-token";
  const health = buildPaymentHealth(config({
    ASAAS_ACCESS_TOKEN: accessToken,
    INTER_CLIENT_SECRET: clientSecret
  }), { ...emptyMetrics, lastWebhookAt: new Date() });
  const serialized = JSON.stringify(health);
  assert.doesNotMatch(serialized, new RegExp(`${clientSecret}|${accessToken}`));
  assert.equal("clientSecret" in health.inter, false);
  assert.equal("accessToken" in health, false);
});

test("métricas recebidas da camada interna são preservadas sem payloads", () => {
  const health = buildPaymentHealth(config(), {
    ...emptyMetrics,
    pendingPayments: 3,
    recentFailures: 2,
    recentProviders: [{ provider: "ASAAS", count: 5 }]
  });
  assert.equal(health.metrics.pendingPayments, 3);
  assert.equal(health.metrics.recentFailures, 2);
  assert.deepEqual(health.metrics.recentProviders, [{ provider: "ASAAS", count: 5 }]);
  assert.equal("rawPayload" in health.metrics, false);
});

test("endpoint de saúde exige autenticação administrativa", async () => {
  const app = await buildApp();
  const response = await app.inject({ method: "GET", url: "/internal/life-admin/payments/health" });
  assert.equal(response.statusCode, 401);
  await app.close();
});
