import assert from "node:assert/strict";
import test from "node:test";

import Fastify from "fastify";

import { env } from "./env.js";
import { tokenService } from "../modules/security/token.service.js";

async function observedRequest(remoteAddress: string, headers: Record<string, string> = {}) {
  const app = Fastify({ trustProxy: env.TRUSTED_PROXY_CIDRS });
  app.get("/ip", async (request) => ({ ip: request.ip, ipHash: tokenService.hashOptionalValue(request.ip) }));

  try {
    const response = await app.inject({ method: "GET", url: "/ip", remoteAddress, headers });
    assert.equal(response.statusCode, 200);
    return response.json<{ ip: string; ipHash: string }>();
  } finally {
    await app.close();
  }
}

test("Nginx local em IPv4 e IPv6 fornece XFF normalizado ao Fastify", async () => {
  for (const remoteAddress of ["127.0.0.1", "::1"]) {
    for (const host of ["gfroyal.com", "www.gfroyal.com"]) {
      const result = await observedRequest(remoteAddress, {
        host,
        "x-forwarded-for": "198.51.100.42",
        "x-real-ip": "203.0.113.10",
        "cf-connecting-ip": "203.0.113.11"
      });
      assert.equal(result.ip, "198.51.100.42");
    }
  }
  assert.equal((await observedRequest("127.0.0.1", { "x-forwarded-for": "2001:db8::42" })).ip, "2001:db8::42");
});

test("pares nao confiaveis nao podem impor XFF, X-Real-IP ou CF-Connecting-IP", async () => {
  for (const remoteAddress of ["203.0.113.10", "173.245.48.5"]) {
    const result = await observedRequest(remoteAddress, {
      "x-forwarded-for": "198.51.100.42, 198.51.100.43",
      "x-real-ip": "198.51.100.44",
      "cf-connecting-ip": "198.51.100.45"
    });
    assert.equal(result.ip, remoteAddress);
  }
});

test("sem XFF vale o par TCP, independentemente dos outros cabecalhos", async () => {
  assert.equal((await observedRequest("127.0.0.1", {
    "x-real-ip": "198.51.100.42",
    "cf-connecting-ip": "198.51.100.43"
  })).ip, "127.0.0.1");
});

test("a formula HMAC mantem hashes estaveis por IP e diferentes entre IPs", async () => {
  const first = await observedRequest("127.0.0.1", { "x-forwarded-for": "198.51.100.42" });
  const again = await observedRequest("::1", { "x-forwarded-for": "198.51.100.42" });
  const other = await observedRequest("127.0.0.1", { "x-forwarded-for": "198.51.100.43" });
  assert.equal(first.ipHash, again.ipHash);
  assert.notEqual(first.ipHash, other.ipHash);
  assert.equal(first.ipHash, tokenService.hashOptionalValue(first.ip));
});
