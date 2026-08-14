import assert from "node:assert/strict";
import test from "node:test";

import { createExternalRequestSignal, isExternalRequestTimeout } from "./external-http.js";

test("deadline HTTP externo aborta a requisicao no tempo configurado", async () => {
  const signal = createExternalRequestSignal(10);

  await new Promise<void>((resolve) => signal.addEventListener("abort", () => resolve(), { once: true }));

  assert.equal(signal.aborted, true);
  assert.equal(isExternalRequestTimeout(signal.reason), true);
});
