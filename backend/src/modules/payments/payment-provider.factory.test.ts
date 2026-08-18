import assert from "node:assert/strict";
import test from "node:test";

import { getPaymentProvider, getPaymentProviderForStoredPayment } from "./payment-provider.factory.js";

test("factory seleciona Woovi explicitamente", () => {
  assert.equal(getPaymentProvider("woovi").provider, "woovi");
});

test("factory sempre retorna Woovi (unico provider ativo)", () => {
  assert.equal(getPaymentProvider().provider, "woovi");
});

test("getPaymentProviderForStoredPayment retorna null para pagamentos historicos do Asaas", () => {
  assert.equal(getPaymentProviderForStoredPayment("asaas"), null);
});

test("pagamentos historicos do Inter continuam aceitos como dados, sem provider ativo", () => {
  assert.equal(getPaymentProviderForStoredPayment("inter"), null);
});

test("getPaymentProviderForStoredPayment resolve somente Woovi para consultas ativas", () => {
  assert.equal(getPaymentProviderForStoredPayment("woovi")?.provider, "woovi");
});
