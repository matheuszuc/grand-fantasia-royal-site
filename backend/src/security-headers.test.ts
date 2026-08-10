import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "./app.js";

test("API emite CSP estrita sem unsafe-inline", async () => {
  const app = await buildApp();

  try {
    const response = await app.inject({ method: "GET", url: "/health" });
    const csp = response.headers["content-security-policy"];

    assert.equal(response.statusCode, 200);
    assert.equal(typeof csp, "string");
    assert.equal(csp?.includes("unsafe-inline"), false);
    assert.equal(csp?.includes("default-src 'none'"), true);
    assert.equal(csp?.includes("frame-ancestors 'none'"), true);
  } finally {
    await app.close();
  }
});
