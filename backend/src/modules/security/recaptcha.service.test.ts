import assert from "node:assert/strict";
import test from "node:test";

import { env } from "../../config/env.js";
import { AppError, RecaptchaError } from "../../utils/safe-error.js";
import { RecaptchaService } from "./recaptcha.service.js";

test("reCAPTCHA v2 envia AbortSignal configurado e aceita token valido", async () => {
  const previousEnabled = env.RECAPTCHA_ENABLED;
  const previousSecret = env.RECAPTCHA_V2_SECRET_KEY;
  const previousHosts = env.RECAPTCHA_ALLOWED_HOSTNAMES;
  let capturedSignal: AbortSignal | null | undefined;
  const fetchMock: typeof fetch = async (_input, init) => {
    capturedSignal = init?.signal;
    return new Response(JSON.stringify({
      success: true,
      hostname: "localhost",
      challenge_ts: new Date().toISOString()
    }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    env.RECAPTCHA_ENABLED = true;
    env.RECAPTCHA_V2_SECRET_KEY = "test-secret";
    env.RECAPTCHA_ALLOWED_HOSTNAMES = ["localhost"];
    const service = new RecaptchaService(fetchMock, () => 1000);

    await assert.doesNotReject(service.verify("token", "login"));
    assert.ok(capturedSignal instanceof AbortSignal);
  } finally {
    env.RECAPTCHA_ENABLED = previousEnabled;
    env.RECAPTCHA_V2_SECRET_KEY = previousSecret;
    env.RECAPTCHA_ALLOWED_HOSTNAMES = previousHosts;
  }
});

test("timeout do reCAPTCHA retorna erro generico e seguro", async () => {
  const previousEnabled = env.RECAPTCHA_ENABLED;
  const previousSecret = env.RECAPTCHA_V2_SECRET_KEY;
  const fetchMock: typeof fetch = async (_input, init) => {
    await new Promise<void>((_resolve, reject) => {
      init?.signal?.addEventListener("abort", () => reject(init.signal?.reason), { once: true });
    });
    throw new Error("unreachable");
  };

  try {
    env.RECAPTCHA_ENABLED = true;
    env.RECAPTCHA_V2_SECRET_KEY = "test-secret";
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
    env.RECAPTCHA_V2_SECRET_KEY = previousSecret;
  }
});

test("reCAPTCHA v2 rejeita token ausente", async () => {
  const previousEnabled = env.RECAPTCHA_ENABLED;
  const previousSecret = env.RECAPTCHA_V2_SECRET_KEY;
  env.RECAPTCHA_ENABLED = true;
  env.RECAPTCHA_V2_SECRET_KEY = "test-secret";

  try {
    const service = new RecaptchaService(async () => {
      throw new Error("nao deveria chamar siteverify sem token");
    });

    await assert.rejects(
      service.verify(undefined, "login"),
      (error) => error instanceof RecaptchaError && error.details.reasonCode === "TOKEN_MISSING"
    );
  } finally {
    env.RECAPTCHA_ENABLED = previousEnabled;
    env.RECAPTCHA_V2_SECRET_KEY = previousSecret;
  }
});

test("reCAPTCHA v2 rejeita success:false e hostname fora da lista permitida", async () => {
  const previousEnabled = env.RECAPTCHA_ENABLED;
  const previousSecret = env.RECAPTCHA_V2_SECRET_KEY;
  const previousHosts = [...env.RECAPTCHA_ALLOWED_HOSTNAMES];
  env.RECAPTCHA_ENABLED = true;
  env.RECAPTCHA_V2_SECRET_KEY = "test-secret";
  env.RECAPTCHA_ALLOWED_HOSTNAMES = ["app.example.com"];

  try {
    const rejectedByGoogle = new RecaptchaService(async () =>
      new Response(JSON.stringify({ success: false, "error-codes": ["invalid-input-response"] }))
    );
    await assert.rejects(
      rejectedByGoogle.verify("token", "login"),
      (error) => error instanceof RecaptchaError && error.code === "RECAPTCHA_FAILED" &&
        error.details.reasonCode === "SITEVERIFY_REJECTED"
    );

    const wrongHostname = new RecaptchaService(async () =>
      new Response(JSON.stringify({ success: true, hostname: "evil.example.com", challenge_ts: new Date().toISOString() }))
    );
    await assert.rejects(
      wrongHostname.verify("token", "login"),
      (error) => error instanceof RecaptchaError && error.code === "RECAPTCHA_FAILED" &&
        error.details.reasonCode === "HOSTNAME_INVALID"
    );
  } finally {
    env.RECAPTCHA_ENABLED = previousEnabled;
    env.RECAPTCHA_V2_SECRET_KEY = previousSecret;
    env.RECAPTCHA_ALLOWED_HOSTNAMES = previousHosts;
  }
});
