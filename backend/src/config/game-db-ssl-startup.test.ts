import assert from "node:assert/strict";
import { spawnSync } from "node:child_process";
import { resolve } from "node:path";
import test from "node:test";

function startup(overrides: Record<string, string | undefined> = {}, listen = false) {
  return spawnSync(process.execPath, [
    "--require", "./scripts/node-test-bootstrap.cjs", "--import", "tsx", "--input-type=module", "-e",
    listen
      ? 'const { buildApp } = await import("./src/app.ts"); const app = await buildApp(); await app.listen({host:"127.0.0.1",port:0}); console.log("STARTUP_OK"); await app.close();'
      : 'await import("./src/config/env.ts"); console.log("STARTUP_OK");'
  ], {
    cwd: process.cwd(), encoding: "utf8", timeout: 15_000,
    env: {
      ...process.env,
      DOTENV_CONFIG_PATH: resolve(".env.startup-fixture-not-present"),
      NODE_ENV: "production", HOST: "127.0.0.1",
      FRONTEND_URL: "https://gfroyal.com", APP_PUBLIC_URL: "https://gfroyal.com",
      CORS_ORIGIN: "https://gfroyal.com", ALLOW_PAYMENT_SIMULATOR: "false",
      SECURITY_EVENT_HMAC_KEY: "test-only-hmac-key-12345678901234567890",
      DISCORD_CLIENT_ID: "test-client", DISCORD_CLIENT_SECRET: "test-secret",
      DISCORD_REDIRECT_URI: "https://gfroyal.com/api/integrations/discord/callback",
      EMAIL_PROVIDER: "resend", RESEND_API_KEY: "test-only",
      RECAPTCHA_ENABLED: "true", RECAPTCHA_SECRET_KEY: "test-only",
      ADMIN_RESET_CONFIRMATION_CODE: "test-reset-code-123456789!",
      ADMIN_HIGH_VALUE_CONFIRMATION_CODE: "test-high-value-code-123456789!",
      BATTLE_PASS_WEBHOOK_SECRET: "test-webhook-secret-123456789",
      DISCORD_CONTENT_WEBHOOK_SECRET: "test-discord-secret-123456789",
      PENDING_GAME_ACCOUNT_ENCRYPTION_KEY: "a".repeat(43),
      WOOVI_APP_ID: "test-app", WOOVI_WEBHOOK_PUBLIC_KEY: "test-public-key",
      WOOVI_BASE_URL: "https://api.woovi.com",
      GF_DB_HOST: "203.0.113.10", GF_DB_SSL: "false",
      ...overrides
    }
  });
}

test("producao inicia HTTP sem SSL GF em host publico e emite aviso explicito", () => {
  const result = startup({}, true);
  assert.equal(result.error, undefined);
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /STARTUP_OK/);
  assert.match(result.stderr, /AVISO DE SEGURANCA.*SEM SSL.*GF_DB_SSL=false.*GF_DB_HOST=203\.0\.113\.10.*sem criptografia.*administrador.*GF_DB_SSL=true/);
});

test("SSL GF ativo e hosts privados nao emitem aviso de conexao publica sem SSL", () => {
  for (const config of [{ GF_DB_SSL: "true" }, { GF_DB_HOST: "127.0.0.1" }, { GF_DB_HOST: "10.0.0.5" }]) {
    const result = startup(config);
    assert.equal(result.status, 0, result.stderr);
    assert.doesNotMatch(result.stderr, /AVISO DE SEGURANCA/);
  }
});

test("aviso SSL GF nao impede os demais erros de producao de bloquear startup", () => {
  for (const [config, message] of [
    [{ HOST: undefined }, /HOST is required in production/],
    [{ CORS_ORIGIN: "http:\/\/example.com" }, /CORS_ORIGIN entries must use HTTPS/],
    [{ ALLOW_PAYMENT_SIMULATOR: "true" }, /ALLOW_PAYMENT_SIMULATOR must not be true/],
    [{ RECAPTCHA_ENABLED: "false" }, /RECAPTCHA_ENABLED must be true/]
  ] as const) {
    const result = startup(config);
    assert.equal(result.status, 1, result.stderr);
    assert.match(result.stderr, message);
    assert.doesNotMatch(result.stdout, /STARTUP_OK/);
  }
});
