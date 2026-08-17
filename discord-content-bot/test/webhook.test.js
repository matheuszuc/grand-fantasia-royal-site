import assert from "node:assert/strict";
import test from "node:test";

import { sendWebhook } from "../src/webhook.js";

const config = { webhookUrl: "https://site.test/webhooks/discord-content", webhookSecret: "secret", maxRetries: 2, retryBaseMs: 1 };
const logger = { warn: async () => {} };

test("envia Bearer e serializa o payload", async () => {
  let request;
  const result = await sendWebhook({ hello: "world" }, config, logger, async (url, init) => {
    request = { url, init };
    return new Response('{"applied":true}', { status: 200, headers: { "content-type": "application/json" } });
  });
  assert.equal(request.url, config.webhookUrl);
  assert.equal(request.init.headers.authorization, "Bearer secret");
  assert.equal(request.init.body, '{"hello":"world"}');
  assert.deepEqual(result, { applied: true });
});

test("repete erro transitorio e finaliza quando o backend responde", async () => {
  let attempts = 0;
  await sendWebhook({}, config, logger, async () => {
    attempts += 1;
    return new Response(attempts === 1 ? "temporario" : "{}", { status: attempts === 1 ? 503 : 200 });
  });
  assert.equal(attempts, 2);
});
