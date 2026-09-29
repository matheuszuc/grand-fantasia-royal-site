import assert from "node:assert/strict";
import { Writable } from "node:stream";
import test from "node:test";

import Fastify from "fastify";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { resetRateLimitsForTests } from "../security/rate-limit.js";
import { CLIENT_ERROR_RATE_LIMIT_MAX, clientErrorsRoutes } from "./client-errors.routes.js";

async function buildTestApp() {
  const lines: string[] = [];
  const stream = new Writable({
    write(chunk, _encoding, callback) {
      lines.push(chunk.toString());
      callback();
    }
  });
  const app = Fastify({ logger: { level: "info", stream } });
  await app.register(clientErrorsRoutes, { prefix: "/api/client-errors" });
  await app.ready();
  const clientErrorLogs = () =>
    lines.map((line) => JSON.parse(line) as Record<string, unknown>).filter((entry) => entry.tag === "client-error");
  return { app, lines, clientErrorLogs };
}

const validPayload = {
  message: "TypeError: Cannot read properties of undefined (reading 'render')",
  stack: "TypeError: boom\n    at render (https://gfroyal.com/assets/index-abc.js:1:2)",
  source: "boundary",
  route: "/login",
  userAgent: "Mozilla/5.0 (Linux; Android 10) Chrome/154.0 Mobile",
  language: "pt-BR",
  hostname: "www.gfroyal.com",
  timestamp: "2026-09-29T12:00:00.000Z",
  buildVersion: "abc1234"
};

function post(app: Awaited<ReturnType<typeof buildTestApp>>["app"], payload: unknown, ip = "203.0.113.50") {
  return app.inject({
    method: "POST",
    url: "/api/client-errors",
    remoteAddress: ip,
    headers: { "content-type": "application/json", origin: "https://gfroyal.com" },
    payload: payload as Record<string, unknown>
  });
}

test("client-errors: rota registrada no app sem exigir autenticacao", async () => {
  const app = await buildApp();
  await app.ready();
  try {
    assert.equal(app.hasRoute({ method: "POST", url: "/api/client-errors" }), true);
  } finally {
    await app.close();
  }
});

test("client-errors: payload valido e registrado com a tag client-error", async () => {
  resetRateLimitsForTests();
  const { app, clientErrorLogs } = await buildTestApp();
  try {
    const response = await post(app, validPayload);
    assert.equal(response.statusCode, 204);
    const [entry] = clientErrorLogs();
    assert.ok(entry);
    assert.deepEqual(entry.clientError, validPayload);
  } finally {
    await app.close();
    resetRateLimitsForTests();
  }
});

test("client-errors: campos gigantes sao truncados", async () => {
  resetRateLimitsForTests();
  const { app, clientErrorLogs } = await buildTestApp();
  try {
    const response = await post(app, {
      ...validPayload,
      message: "m ".repeat(2000),
      stack: "at x ".repeat(4000),
      userAgent: "u ".repeat(1000),
      route: "/a".repeat(500)
    });
    assert.equal(response.statusCode, 204);
    const clientError = clientErrorLogs()[0]?.clientError as { message: string; stack: string; userAgent: string; route: string };
    assert.ok(clientError.message.length <= 500);
    assert.ok(clientError.stack.length <= 4000);
    assert.ok(clientError.userAgent.length <= 300);
    assert.ok(clientError.route.length <= 200);
  } finally {
    await app.close();
    resetRateLimitsForTests();
  }
});

test("client-errors: corpo acima do limite e recusado sem log", async () => {
  resetRateLimitsForTests();
  const { app, clientErrorLogs } = await buildTestApp();
  try {
    const response = await post(app, { ...validPayload, stack: "x".repeat(64 * 1024) });
    assert.equal(response.statusCode, 413);
    assert.equal(clientErrorLogs().length, 0);
  } finally {
    await app.close();
    resetRateLimitsForTests();
  }
});

test("client-errors: campos sensiveis nunca chegam ao log", async () => {
  resetRateLimitsForTests();
  const { app, lines } = await buildTestApp();
  try {
    const response = await post(app, {
      ...validPayload,
      message: "Error at https://gfroyal.com/reset-password?token=supersecretresettoken1234 for player@example.com password=Hunter2!",
      stack: "Error\n    at fetch (https://gfroyal.com/login?email=player%40example.com#frag) Bearer eyJhbGciOiJIUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl",
      route: "/verify-email?code=123456&email=player@example.com",
      email: "player@example.com",
      password: "Hunter2!",
      cookie: "gfr_session=abc",
      recaptchaToken: "03AFcWeA-recaptcha-token-value",
      formData: { email: "player@example.com" }
    });
    assert.equal(response.statusCode, 204);
    const output = lines.join("\n");
    for (const secret of ["player@example.com", "player%40example.com", "Hunter2!", "supersecretresettoken1234", "gfr_session", "03AFcWeA", "eyJhbGci", "code=123456", "#frag", "formData"]) {
      assert.equal(output.includes(secret), false, `vazou: ${secret}`);
    }
    assert.match(output, /"route":"\/verify-email"/);
  } finally {
    await app.close();
    resetRateLimitsForTests();
  }
});

test("client-errors: rate limit por IP", async () => {
  resetRateLimitsForTests();
  const { app, clientErrorLogs } = await buildTestApp();
  try {
    for (let index = 0; index < CLIENT_ERROR_RATE_LIMIT_MAX; index += 1) {
      assert.equal((await post(app, validPayload)).statusCode, 204);
    }
    assert.equal((await post(app, validPayload)).statusCode, 429);
    assert.equal((await post(app, validPayload, "203.0.113.51")).statusCode, 204);
    assert.equal(clientErrorLogs().length, CLIENT_ERROR_RATE_LIMIT_MAX + 1);
  } finally {
    await app.close();
    resetRateLimitsForTests();
  }
});

test("client-errors: exige JSON e, fora de dev, origem permitida", async () => {
  resetRateLimitsForTests();
  const previousEnv = env.NODE_ENV;
  const { app, clientErrorLogs } = await buildTestApp();
  try {
    const textResponse = await app.inject({
      method: "POST",
      url: "/api/client-errors",
      headers: { "content-type": "text/plain" },
      payload: "boom"
    });
    assert.equal(textResponse.statusCode, 415);

    env.NODE_ENV = "production";
    const foreign = await app.inject({
      method: "POST",
      url: "/api/client-errors",
      headers: { "content-type": "application/json", origin: "https://evil.example" },
      payload: validPayload
    });
    assert.equal(foreign.statusCode, 204);
    assert.equal(clientErrorLogs().length, 0);

    assert.equal((await post(app, validPayload)).statusCode, 204);
    assert.equal(clientErrorLogs().length, 1);
  } finally {
    env.NODE_ENV = previousEnv;
    await app.close();
    resetRateLimitsForTests();
  }
});

test("client-errors: atras do Nginx local o rate limit usa o IP real (XFF), nao 127.0.0.1", async () => {
  resetRateLimitsForTests();
  const app = await buildApp();
  await app.ready();
  const send = (remoteAddress: string, forwardedFor?: string) =>
    app.inject({
      method: "POST",
      url: "/api/client-errors",
      remoteAddress,
      headers: {
        "content-type": "application/json",
        origin: "https://gfroyal.com",
        ...(forwardedFor ? { "x-forwarded-for": forwardedFor } : {})
      },
      payload: validPayload
    });
  try {
    for (let index = 0; index < CLIENT_ERROR_RATE_LIMIT_MAX; index += 1) {
      assert.equal((await send("127.0.0.1", "198.51.100.42")).statusCode, 204);
    }
    assert.equal((await send("127.0.0.1", "198.51.100.42")).statusCode, 429);
    // Outro jogador atras do mesmo proxy local tem cota propria.
    assert.equal((await send("::1", "198.51.100.43")).statusCode, 204);
    // Par nao confiavel nao escapa do limite forjando XFF.
    for (let index = 0; index < CLIENT_ERROR_RATE_LIMIT_MAX; index += 1) {
      await send("203.0.113.77", `198.51.100.${100 + index}`);
    }
    assert.equal((await send("203.0.113.77", "198.51.100.200")).statusCode, 429);
  } finally {
    await app.close();
    resetRateLimitsForTests();
  }
});
