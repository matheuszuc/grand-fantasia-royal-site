import assert from "node:assert/strict";
import test from "node:test";

import { env } from "../../config/env.js";
import { AppError, RecaptchaError } from "../../utils/safe-error.js";
import { RecaptchaService } from "./recaptcha.service.js";

test("reCAPTCHA envia AbortSignal configurado", async () => {
  const previousEnabled = env.RECAPTCHA_ENABLED;
  const previousSecret = env.RECAPTCHA_SECRET_KEY;
  const previousHosts = env.RECAPTCHA_ALLOWED_HOSTNAMES;
  let capturedSignal: AbortSignal | null | undefined;
  const fetchMock: typeof fetch = async (_input, init) => {
    capturedSignal = init?.signal;
    return new Response(JSON.stringify({
      success: true,
      action: "login",
      hostname: "localhost",
      challenge_ts: new Date().toISOString()
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    env.RECAPTCHA_ENABLED = true;
    env.RECAPTCHA_SECRET_KEY = "test-secret";
    env.RECAPTCHA_ALLOWED_HOSTNAMES = ["localhost"];
    const service = new RecaptchaService(fetchMock, () => 1000);

    assert.equal((await service.verify("token", "login")).outcome, "pass");
    assert.ok(capturedSignal instanceof AbortSignal);
  } finally {
    env.RECAPTCHA_ENABLED = previousEnabled;
    env.RECAPTCHA_SECRET_KEY = previousSecret;
    env.RECAPTCHA_ALLOWED_HOSTNAMES = previousHosts;
  }
});

test("timeout do reCAPTCHA retorna erro generico e seguro", async () => {
  const previousEnabled = env.RECAPTCHA_ENABLED;
  const previousSecret = env.RECAPTCHA_SECRET_KEY;
  const fetchMock: typeof fetch = async (_input, init) => {
    await new Promise<void>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });
    throw new Error("unreachable");
  };

  try {
    env.RECAPTCHA_ENABLED = true;
    env.RECAPTCHA_SECRET_KEY = "test-secret";
    const service = new RecaptchaService(fetchMock, () => 5);

    await assert.rejects(
      service.verify("token", "login"),
      (error) =>
        error instanceof AppError &&
        error.statusCode === 503 &&
        error.code === "RECAPTCHA_SERVICE_UNAVAILABLE" &&
        !error.message.toLowerCase().includes("timeout")
    );
  } finally {
    env.RECAPTCHA_ENABLED = previousEnabled;
    env.RECAPTCHA_SECRET_KEY = previousSecret;
  }
});

test("reCAPTCHA rejeita action, hostname e timestamp fora do contexto esperado", async () => {
  const previousEnabled = env.RECAPTCHA_ENABLED;
  const previousSecret = env.RECAPTCHA_SECRET_KEY;
  const previousHosts = [...env.RECAPTCHA_ALLOWED_HOSTNAMES];
  env.RECAPTCHA_ENABLED = true;
  env.RECAPTCHA_SECRET_KEY = "test-secret";
  env.RECAPTCHA_ALLOWED_HOSTNAMES = ["app.example.com"];

  try {
    for (const invalid of [
      { action: "register", hostname: "app.example.com", challenge_ts: new Date().toISOString(), reason: "ACTION_INVALID" },
      { action: "login", hostname: "evil.example.com", challenge_ts: new Date().toISOString(), reason: "HOSTNAME_INVALID" },
      { action: "login", hostname: "app.example.com", challenge_ts: new Date(Date.now() - 600_000).toISOString(), reason: "TOKEN_EXPIRED" }
    ]) {
      const { reason, ...response } = invalid;
      const service = new RecaptchaService(async () => new Response(JSON.stringify({ success: true, score: 0.9, ...response })));
      await assert.rejects(
        service.verify("token", "login"),
        (error) => error instanceof RecaptchaError && error.code === "RECAPTCHA_FAILED" &&
          error.details.reasonCode === reason && error.details.score === 0.9
      );
    }
  } finally {
    env.RECAPTCHA_ENABLED = previousEnabled;
    env.RECAPTCHA_SECRET_KEY = previousSecret;
    env.RECAPTCHA_ALLOWED_HOSTNAMES = previousHosts;
  }
});
