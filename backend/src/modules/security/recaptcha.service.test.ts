import assert from "node:assert/strict";
import test from "node:test";

import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { RecaptchaService } from "./recaptcha.service.js";

test("reCAPTCHA envia AbortSignal configurado", async () => {
  const previousEnabled = env.RECAPTCHA_ENABLED;
  const previousSecret = env.RECAPTCHA_SECRET_KEY;
  let capturedSignal: AbortSignal | null | undefined;
  const fetchMock: typeof fetch = async (_input, init) => {
    capturedSignal = init?.signal;
    return new Response(JSON.stringify({ success: true }), {
      status: 200,
      headers: { "Content-Type": "application/json" }
    });
  };

  try {
    env.RECAPTCHA_ENABLED = true;
    env.RECAPTCHA_SECRET_KEY = "test-secret";
    const service = new RecaptchaService(fetchMock, () => 1000);

    assert.equal((await service.verify("token")).outcome, "pass");
    assert.ok(capturedSignal instanceof AbortSignal);
  } finally {
    env.RECAPTCHA_ENABLED = previousEnabled;
    env.RECAPTCHA_SECRET_KEY = previousSecret;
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
      service.verify("token"),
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
