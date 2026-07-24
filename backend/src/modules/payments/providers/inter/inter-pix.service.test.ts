import assert from "node:assert/strict";
import test from "node:test";

import { InterHttpClient } from "./inter-http-client.js";
import { buildInterTxid, getMissingInterConfig } from "./inter-pix.service.js";

test("txid Inter e estavel, alfanumerico e tem 35 caracteres", () => {
  const first = buildInterTxid("7d50c59e-5eed-4a98-8b8d-6626edc1695d");
  assert.equal(first, buildInterTxid("7d50c59e-5eed-4a98-8b8d-6626edc1695d"));
  assert.match(first, /^[a-zA-Z0-9]{35}$/);
  assert.notEqual(first, buildInterTxid("22d6b157-4073-4659-9c1e-90d487dcad7f"));
});

test("configuracao Inter incompleta e detectada sem revelar valores", () => {
  assert.deepEqual(getMissingInterConfig({}), [
    "INTER_CLIENT_ID", "INTER_CLIENT_SECRET", "INTER_CERT_PATH", "INTER_KEY_PATH", "INTER_PIX_KEY"
  ]);
});

test("token OAuth e compartilhado por renovacoes concorrentes e reutilizado", async () => {
  let tokenCalls = 0;
  let apiCalls = 0;
  const requestFn = async (url: URL) => {
    if (url.pathname.includes("/oauth/")) {
      tokenCalls += 1;
      return { status: 200, body: { access_token: "secret-token", expires_in: 3600 }, headers: {} };
    }
    apiCalls += 1;
    return { status: 200, body: { ok: true }, headers: {} };
  };
  const client = new InterHttpClient({
    clientId: "client", clientSecret: "secret", certPath: "", keyPath: "",
    tokenUrl: "https://example.test/oauth/v2/token", timeoutMs: 1000, scopes: "cob.read"
  }, requestFn);

  await Promise.all([
    client.request("https://example.test/pix/v2/cob/a", { retrySafe: true }),
    client.request("https://example.test/pix/v2/cob/b", { retrySafe: true })
  ]);
  await client.request("https://example.test/pix/v2/cob/c", { retrySafe: true });
  assert.equal(tokenCalls, 1);
  assert.equal(apiCalls, 3);
});
