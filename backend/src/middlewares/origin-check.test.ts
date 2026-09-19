import assert from "node:assert/strict";
import test from "node:test";

import { env } from "../config/env.js";
import { isAllowedOrigin } from "../config/cors.js";
import { isRequestOriginAllowed, shouldBypassOriginCheck } from "./origin-check.js";

// Item 5 — o bypass valia para qualquer NODE_ENV != production, entao staging
// (e qualquer ambiente nao-produtivo exposto) rodava sem verificacao nenhuma de
// origem. Agora somente desenvolvimento pula.
test("apenas desenvolvimento pula a verificacao de origem", () => {
  assert.equal(shouldBypassOriginCheck("development"), true);
  assert.equal(shouldBypassOriginCheck("production"), false);
  assert.equal(shouldBypassOriginCheck("test"), false);
  assert.equal(shouldBypassOriginCheck("staging"), false);
});

// Item 5 — a verificacao olhava so FRONTEND_URL, ignorando CORS_ORIGIN. Uma
// origem legitimamente liberada no CORS era recusada aqui: as duas listas
// divergiam. Agora as duas leem a mesma allowlist.
test("origin check e CORS compartilham a mesma allowlist", () => {
  const previous = { frontendUrl: env.FRONTEND_URL, corsOrigin: env.CORS_ORIGIN };
  env.FRONTEND_URL = "https://gfroyal.com";
  env.CORS_ORIGIN = "https://staging.gfroyal.com";

  try {
    const secondary = "https://staging.gfroyal.com";
    // O CORS aceita a origem secundaria...
    assert.equal(isAllowedOrigin(secondary), true);
    // ...e o middleware precisa aceitar exatamente a mesma.
    assert.equal(isRequestOriginAllowed({ origin: secondary }), true);
    assert.equal(isRequestOriginAllowed({ origin: "https://gfroyal.com" }), true);
    assert.equal(isRequestOriginAllowed({ origin: "https://www.gfroyal.com" }), true);
    assert.equal(isRequestOriginAllowed({ referer: "https://www.gfroyal.com/" }), true);
    assert.equal(isRequestOriginAllowed({ referer: `${secondary}/dashboard` }), true);

    assert.equal(isRequestOriginAllowed({ origin: "https://evil.test" }), false);
    assert.equal(isRequestOriginAllowed({ origin: "https://gfroyal.com.evil.test" }), false);
    assert.equal(isRequestOriginAllowed({ origin: "https://www.gfroyal.com.evil.test" }), false);
    assert.equal(isRequestOriginAllowed({ referer: "https://evil.test/dashboard" }), false);
    // Sem Origin nem Referer nao ha o que liberar.
    assert.equal(isRequestOriginAllowed({}), false);
  } finally {
    env.FRONTEND_URL = previous.frontendUrl;
    env.CORS_ORIGIN = previous.corsOrigin;
  }
});
