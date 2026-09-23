import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import test from "node:test";

import { resolveSessionCookieName } from "../../config/cookies.js";
import { prisma } from "../../database/prisma.js";
import { runWithUniformTiming } from "../../utils/uniform-timing.js";
import { createOauthState, verifyOauthState } from "../integrations/oauth-state.js";
import {
  createRegistrationDiscordGrant,
  verifyRegistrationDiscordGrant
} from "../integrations/registration-discord-grant.js";
import { isIdentifyingIp } from "../sessions/sessions.service.js";
import { consumePersistentRateLimit } from "./rate-limit.js";
import { tokenService } from "./token.service.js";

test("uniform timing holds fast outcomes until the deadline", async () => {
  const started = Date.now();
  const outcome = await runWithUniformTiming(async () => "fast", { targetMs: 120, jitterMs: 0, onLateFailure: () => {} });
  assert.deepEqual(outcome, { status: "done", value: "fast" });
  assert.ok(Date.now() - started >= 110);
});

test("uniform timing answers late work at the deadline and reports its later failure", async () => {
  let reported: unknown;
  let rejectWork!: (error: Error) => void;
  const started = Date.now();
  const outcome = await runWithUniformTiming(
    () => new Promise<string>((_resolve, reject) => { rejectWork = reject; }),
    { targetMs: 50, jitterMs: 0, onLateFailure: (error) => { reported = error; } }
  );
  assert.deepEqual(outcome, { status: "late" });
  assert.ok(Date.now() - started < 1000);
  rejectWork(new Error("delivery failed"));
  await new Promise((resolve) => setImmediate(resolve));
  assert.equal((reported as Error).message, "delivery failed");
});

test("uniform timing surfaces early errors only after the deadline", async () => {
  const started = Date.now();
  const outcome = await runWithUniformTiming(async () => { throw new Error("bad input"); },
    { targetMs: 80, jitterMs: 0, onLateFailure: () => {} });
  assert.equal(outcome.status, "error");
  assert.ok(Date.now() - started >= 70);
});

test("production session cookie always carries the __Host- prefix", () => {
  assert.equal(resolveSessionCookieName("site_universe_session", true), "__Host-site_universe_session");
  assert.equal(resolveSessionCookieName("__Host-custom", true), "__Host-custom");
  assert.equal(resolveSessionCookieName("site_universe_session", false), "site_universe_session");
});

test("loopback and private addresses never count as a known login IP", () => {
  for (const ip of ["127.0.0.1", "::1", "::ffff:127.0.0.1", "10.0.0.4", "192.168.1.10", "172.20.1.1", "fd12::1", "fe80::1", undefined]) {
    assert.equal(isIdentifyingIp(ip), false, String(ip));
  }
  for (const ip of ["198.51.100.7", "172.32.0.1", "2001:db8::1"]) {
    assert.equal(isIdentifyingIp(ip), true, ip);
  }
});

test("short verification codes are keyed HMACs, not bare SHA-256", () => {
  assert.notEqual(tokenService.hashShortCode("123456"), tokenService.hashToken("123456"));
  assert.equal(tokenService.hashShortCode("123456"), tokenService.hashShortCode("123456"));
});

test("Discord grant and OAuth state are no longer signed directly with the client secret", () => {
  const secret = "synthetic-client-secret";
  const grant = createRegistrationDiscordGrant("user-1", secret);
  assert.equal(verifyRegistrationDiscordGrant(grant, secret).userId, "user-1");
  assert.throws(() => verifyRegistrationDiscordGrant(grant, "other-secret"));

  const { state, cookieValue } = createOauthState("user-1", secret);
  assert.equal(verifyOauthState({ cookieValue, state, userId: "user-1", secret }), "integrations");
});

test("persistent rate limit counts atomically in Postgres and reopens after the window", async (t) => {
  const key = `test:${randomUUID()}`;
  const keyHash = tokenService.hashOptionalValue(`rate-limit:${key}`)!;
  t.after(() => prisma.rateLimitCounter.deleteMany({ where: { keyHash } }));
  const now = Date.now();

  const concurrent = await Promise.all(
    Array.from({ length: 5 }, () => consumePersistentRateLimit({ key, max: 3, window: "1 minute", now }))
  );
  assert.equal(concurrent.filter(Boolean).length, 3);
  assert.equal(await consumePersistentRateLimit({ key, max: 3, window: "1 minute", now: now + 1000 }), false);

  const stored = await prisma.rateLimitCounter.findUniqueOrThrow({ where: { keyHash } });
  assert.equal(stored.keyHash.includes(key), false);

  assert.equal(await consumePersistentRateLimit({ key, max: 3, window: "1 minute", now: now + 61_000 }), true);
});
