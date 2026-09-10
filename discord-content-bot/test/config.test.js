import assert from "node:assert/strict";
import test from "node:test";

import { loadConfig } from "../src/config.js";

function validEnv(overrides = {}) {
  const env = {
    DISCORD_BOT_TOKEN: "token",
    DISCORD_GUILD_ID: "223456789012345678",
    DISCORD_CONTENT_WEBHOOK_SECRET: "secret",
    SITE_BACKEND_ORIGIN: "https://api.example.com:8443",
    SITE_DISCORD_CONTENT_WEBHOOK_URL: "https://api.example.com:8443/webhooks/discord-content"
  };
  const names = ["ANNOUNCEMENT_PT_BR", "ANNOUNCEMENT_EN_US", "ANNOUNCEMENT_ES", "ANNOUNCEMENT_FR", "EVENT_PT_BR", "EVENT_EN_US", "EVENT_ES", "EVENT_FR", "VIDEO"];
  names.forEach((name, index) => { env[`DISCORD_${name}_CHANNEL_ID`] = String(100000000000000 + index); });
  return { ...env, ...overrides };
}

test("inicializa sem allowlists ausentes ou vazias e exige guild valido", () => {
  for (const overrides of [{}, {
    DISCORD_CONTENT_ALLOWED_AUTHOR_IDS: " ",
    DISCORD_CONTENT_ALLOWED_ROLE_IDS: "",
    DISCORD_CONTENT_ALLOWED_WEBHOOK_IDS: ""
  }]) {
    const config = loadConfig(validEnv(overrides));
    assert.equal(config.channels.size, 9);
    assert.equal(config.allowedAuthorIds.size + config.allowedRoleIds.size + config.allowedWebhookIds.size, 0);
    assert.equal(config.guildId, "223456789012345678");
  }
  assert.throws(() => loadConfig(validEnv({ DISCORD_GUILD_ID: undefined })), /DISCORD_GUILD_ID/);
  assert.throws(() => loadConfig(validEnv({ DISCORD_GUILD_ID: "invalid" })), /DISCORD_GUILD_ID/);
});

test("allowlists opcionais continuam validadas e carregadas individualmente", () => {
  for (const [name, key] of [["AUTHOR", "allowedAuthorIds"], ["ROLE", "allowedRoleIds"], ["WEBHOOK", "allowedWebhookIds"]]) {
    const envName = `DISCORD_CONTENT_ALLOWED_${name}_IDS`;
    assert.deepEqual([...loadConfig(validEnv({ [envName]: "123456789012345" }))[key]], ["123456789012345"]);
    assert.throws(() => loadConfig(validEnv({ [envName]: "invalid" })), /ID Discord invalido/);
  }
});

test("aceita somente o endpoint exato da origem oficial", () => {
  assert.equal(loadConfig(validEnv()).webhookUrl, "https://api.example.com:8443/webhooks/discord-content");
  assert.throws(() => loadConfig(validEnv({ SITE_DISCORD_CONTENT_WEBHOOK_URL: "https://evil.example/webhooks/discord-content" })), /origem oficial/);
  assert.throws(() => loadConfig(validEnv({ SITE_DISCORD_CONTENT_WEBHOOK_URL: "http://api.example.com:8443/webhooks/discord-content", SITE_BACKEND_ORIGIN: "http://api.example.com:8443" })), /HTTPS/);
});

test("HTTP e permitido apenas para backend em loopback", () => {
  const config = loadConfig(validEnv({ SITE_BACKEND_ORIGIN: "http://127.0.0.1:3333", SITE_DISCORD_CONTENT_WEBHOOK_URL: "http://127.0.0.1:3333/webhooks/discord-content" }));
  assert.equal(config.webhookUrl, "http://127.0.0.1:3333/webhooks/discord-content");
});

test("rejeita inteiros parciais, inseguros e fora dos limites", () => {
  assert.throws(() => loadConfig(validEnv({ WEBHOOK_MAX_RETRIES: "5junk" })), /inteiro completo/);
  assert.throws(() => loadConfig(validEnv({ WEBHOOK_MAX_RETRIES: "11" })), /entre 1 e 10/);
  assert.throws(() => loadConfig(validEnv({ WEBHOOK_RETRY_BASE_MS: "99" })), /entre 100 e 30000/);
});
