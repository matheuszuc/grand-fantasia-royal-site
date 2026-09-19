import assert from "node:assert/strict";
import test from "node:test";

import { env } from "./env.js";
import { isAllowedOrigin } from "./cors.js";

test("CORS aceita somente origens oficiais ou configuradas explicitamente", () => {
  const previousFrontendUrl = env.FRONTEND_URL;
  const previousCorsOrigin = env.CORS_ORIGIN;
  env.FRONTEND_URL = "https://gfroyal.com";
  env.CORS_ORIGIN = "https://staging.gfroyal.com, https://gfr-pr-42.vercel.app";

  try {
    assert.equal(isAllowedOrigin("https://gfroyal.com"), true);
    assert.equal(isAllowedOrigin("https://www.gfroyal.com"), true);
    assert.equal(isAllowedOrigin("https://staging.gfroyal.com"), true);
    assert.equal(isAllowedOrigin("https://gfr-pr-42.vercel.app"), true);
    assert.equal(isAllowedOrigin("https://evil.vercel.app"), false);
    assert.equal(isAllowedOrigin("https://gfroyal.com.evil.test"), false);
    assert.equal(isAllowedOrigin("https://www.gfroyal.com.evil.test"), false);
    assert.equal(isAllowedOrigin("https://evil.test"), false);
    assert.equal(isAllowedOrigin("null"), false);
  } finally {
    env.FRONTEND_URL = previousFrontendUrl;
    env.CORS_ORIGIN = previousCorsOrigin;
  }
});
