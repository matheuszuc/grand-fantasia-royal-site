import assert from "node:assert/strict";
import test from "node:test";

import { WooviHttpClient } from "./woovi-http-client.js";
import { getMissingWooviConfig, WooviPixService } from "./woovi-pix.service.js";

test("configuracao Woovi incompleta e detectada sem revelar valores", () => {
  assert.deepEqual(getMissingWooviConfig({}), ["WOOVI_APP_ID"]);
  assert.deepEqual(getMissingWooviConfig({ WOOVI_APP_ID: "app-id" }), []);
});

test("cliente usa Authorization appID sem OAuth ou certificado", async () => {
  let capturedUrl = "";
  let capturedInit: RequestInit | undefined;
  const client = new WooviHttpClient(
    { appId: "app-id-secreto", baseUrl: "https://api.woovi.com", timeoutMs: 1000 },
    (async (input, init) => {
      capturedUrl = String(input);
      capturedInit = init;
      return new Response(JSON.stringify({ ok: true }), {
        status: 200,
        headers: { "content-type": "application/json" }
      });
    }) as typeof fetch
  );

  await client.request("api/v1/charge", { method: "POST", body: { value: 100, correlationID: "order-id" } });

  assert.equal(capturedUrl, "https://api.woovi.com/api/v1/charge");
  assert.equal(new Headers(capturedInit?.headers).get("authorization"), "app-id-secreto");
  assert.equal(capturedInit?.body, JSON.stringify({ value: 100, correlationID: "order-id" }));
});

test("criacao de cobranca envia somente value e Order ID como correlationID", async () => {
  const calls: Array<{ path: string; init: { method?: string; body?: unknown } }> = [];
  const service = new WooviPixService(
    () => ({ WOOVI_APP_ID: "app-id" }),
    () => ({
      request: async <T>(path: string, init: { method?: string; body?: unknown }) => {
        calls.push({ path, init });
        return {
          charge: {
            correlationID: "11111111-1111-4111-8111-111111111111",
            transactionID: "woovi-transaction-1",
            paymentLinkID: "payment-link-1",
            status: "ACTIVE",
            value: 2590,
            brCode: "00020126woovi",
            qrCodeImage: "https://api.woovi.com/qr.png"
          }
        } as T;
      }
    })
  );

  const result = await service.createPixCharge({
    paymentId: "22222222-2222-4222-8222-222222222222",
    orderId: "11111111-1111-4111-8111-111111111111",
    orderNumber: "SU-123",
    amountCents: 2590,
    currency: "BRL",
    payerEmail: "jogador@example.com",
    payerName: "Jogador",
    payerCpfCnpj: "12345678901",
    existingCustomerId: null,
    expiresAt: null,
    idempotencyKey: "idem-1"
  });

  assert.equal(calls[0]?.path, "api/v1/charge");
  assert.deepEqual(calls[0]?.init.body, {
    value: 2590,
    correlationID: "11111111-1111-4111-8111-111111111111"
  });
  assert.equal(result?.provider, "woovi");
  assert.equal(result?.providerPaymentId, "11111111-1111-4111-8111-111111111111");
  assert.equal(result?.providerTransactionId, "woovi-transaction-1");
  assert.equal(result?.pixCopiaECola, "00020126woovi");
  assert.equal(result?.qrCodeImage, "https://api.woovi.com/qr.png");
});
