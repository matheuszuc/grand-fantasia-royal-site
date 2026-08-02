import assert from "node:assert/strict";
import test from "node:test";

import { getPaymentProvider, getPaymentProviderForStoredPayment } from "./payment-provider.factory.js";

test("factory seleciona Inter explicitamente", () => {
  assert.equal(getPaymentProvider("inter").provider, "inter");
});

test("factory sempre retorna Inter (unico provider ativo)", () => {
  assert.equal(getPaymentProvider().provider, "inter");
});

test("getPaymentProviderForStoredPayment retorna null para pagamentos historicos do Asaas", () => {
  assert.equal(getPaymentProviderForStoredPayment("asaas"), null);
});

test("getPaymentProviderForStoredPayment resolve Inter para pagamentos do Inter", () => {
  assert.equal(getPaymentProviderForStoredPayment("inter")?.provider, "inter");
});
