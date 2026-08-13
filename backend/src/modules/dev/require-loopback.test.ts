import assert from "node:assert/strict";
import test from "node:test";

import { isLoopbackAddress } from "./require-loopback.js";

test("simulador aceita somente enderecos loopback", () => {
  for (const address of ["127.0.0.1", "::1", "0:0:0:0:0:0:0:1", "::ffff:127.0.0.1"]) {
    assert.equal(isLoopbackAddress(address), true);
  }

  for (const address of ["0.0.0.0", "10.0.0.8", "192.168.1.10", "203.0.113.7"]) {
    assert.equal(isLoopbackAddress(address), false);
  }
});
