import assert from "node:assert/strict";
import test from "node:test";
import { assertWooviChargeIdentity } from "./orders.service.js";

const order = { id: "order-id", amountCents: 4500, currency: "BRL" };
const payment = { providerPaymentId: "order-id", providerTxid: "tx-1", amountCents: 4500, currency: "BRL" };
const charge = { provider: "woovi", providerPaymentId: "order-id", txid: "tx-1", amountCents: 4500,
  currency: "BRL", metadata: { correlationIDFromProvider: true } };

test("Pix reutilizado exige eco de identidade, txid, valor e moeda da Woovi", () => {
  const check = (candidate: typeof charge) => assertWooviChargeIdentity(order as never, payment as never, candidate as never);
  assert.doesNotThrow(() => check(charge));
  for (const candidate of [
    { ...charge, providerPaymentId: "other-order" },
    { ...charge, txid: "other-tx" },
    { ...charge, amountCents: 5000 },
    { ...charge, currency: "USD" },
    { ...charge, metadata: { correlationIDFromProvider: false } }
  ]) {
    assert.throws(() => check(candidate), (error: { statusCode?: number }) => error.statusCode === 503);
  }
});
