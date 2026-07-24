import assert from "node:assert/strict";
import test from "node:test";

import { getPaymentProvider } from "./payment-provider.factory.js";

test("factory seleciona Inter explicitamente", () => {
  assert.equal(getPaymentProvider("inter").provider, "inter");
});

test("factory seleciona Asaas explicitamente", () => {
  assert.equal(getPaymentProvider("asaas").provider, "asaas");
});
