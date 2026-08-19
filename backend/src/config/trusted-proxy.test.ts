import assert from "node:assert/strict";
import test from "node:test";

import Fastify from "fastify";

import { env } from "./env.js";

async function requestIp(remoteAddress: string, forwardedFor: string) {
  const app = Fastify({ trustProxy: env.TRUSTED_PROXY_CIDRS });
  app.get("/ip", async (request) => ({ ip: request.ip }));

  try {
    const response = await app.inject({
      method: "GET",
      url: "/ip",
      remoteAddress,
      headers: { "x-forwarded-for": forwardedFor }
    });
    return response.json<{ ip: string }>().ip;
  } finally {
    await app.close();
  }
}

test("X-Forwarded-For e ignorado quando a conexao nao vem da Cloudflare", async () => {
  assert.equal(await requestIp("203.0.113.10", "198.51.100.42"), "203.0.113.10");
});

test("X-Forwarded-For informa req.ip quando a conexao vem de uma faixa Cloudflare", async () => {
  assert.equal(await requestIp("173.245.48.5", "198.51.100.42"), "198.51.100.42");
});
