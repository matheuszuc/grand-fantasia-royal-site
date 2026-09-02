import assert from "node:assert/strict";
import test from "node:test";

import { authorizeMessage } from "../src/message-policy.js";
import { processDelete, processMessage, processUpdate, syncChannel } from "../src/sync.js";

const channelId = "323456789012345678";
const allowedAuthorId = "423456789012345678";
const config = {
  channels: new Map([[channelId, { contentType: "video", category: null, language: null }]]),
  allowedAuthorIds: new Set([allowedAuthorId]),
  allowedRoleIds: new Set(["523456789012345678"]),
  allowedWebhookIds: new Set(["623456789012345678"]),
  webhookUrl: "https://example.invalid/webhook",
  webhookSecret: "0123456789abcdef",
  maxRetries: 1,
  retryBaseMs: 1
};
const channelConfig = { contentType: "video", category: null, language: null };

function message(overrides = {}) {
  return {
    id: "723456789012345678",
    guildId: "223456789012345678",
    channelId,
    createdTimestamp: Date.parse("2026-08-26T12:00:00.000Z"),
    content: "https://youtu.be/abcdefghijk",
    embeds: [],
    author: { id: allowedAuthorId, bot: false },
    member: { roles: { cache: new Map() } },
    webhookId: null,
    ...overrides
  };
}

function dependencies() {
  const warnings = [];
  const checkpoints = [];
  let webhookCalls = 0;
  return {
    value: {
      config,
      logger: {
        info: async () => undefined,
        warn: async (_message, metadata) => { warnings.push(metadata); },
        error: async () => undefined
      },
      checkpoints: {
        get: () => null,
        set: async (receivedChannelId, messageId) => { checkpoints.push([receivedChannelId, messageId]); }
      },
      fetchImpl: async () => {
        webhookCalls += 1;
        return { ok: true, status: 200 };
      }
    },
    warnings,
    checkpoints,
    get webhookCalls() { return webhookCalls; }
  };
}

test("policy rejeita canal e autores nao autorizados e aceita autor, cargo ou webhook allowlisted", () => {
  assert.equal(authorizeMessage(message({ channelId: "999999999999999999" }), config).authorized, false);
  assert.equal(authorizeMessage(message({ author: { id: "999999999999999999", bot: false } }), config).authorized, false);
  assert.equal(authorizeMessage(message(), config).authorized, true);
  assert.equal(authorizeMessage(message({ author: { id: "999999999999999999", bot: false }, member: { roles: ["523456789012345678"] } }), config).authorized, true);
  assert.equal(authorizeMessage(message({ author: { id: "999999999999999999", bot: true }, webhookId: "623456789012345678" }), config).authorized, true);
});

test("bot nao autorizado e rejeitado no fluxo em tempo real", async () => {
  const deps = dependencies();
  await processMessage(message({ author: { id: "999999999999999999", bot: true } }), channelConfig, deps.value);
  assert.equal(deps.webhookCalls, 0);
  assert.equal(deps.warnings[0]?.reason, "bot_or_missing_author");
});

test("create, update e delete em tempo real passam pela mesma policy central", async () => {
  const deps = dependencies();
  const unconfiguredChannelMessage = message({ channelId: "999999999999999999" });

  await processMessage(unconfiguredChannelMessage, channelConfig, deps.value);
  await processUpdate(unconfiguredChannelMessage, channelConfig, deps.value);
  await processDelete(unconfiguredChannelMessage, channelConfig, deps.value);

  assert.equal(deps.webhookCalls, 0);
  assert.deepEqual(deps.warnings.map((warning) => warning.reason), [
    "unconfigured_channel",
    "unconfigured_channel",
    "unconfigured_channel"
  ]);
});

test("backfill usa a mesma policy e rejeita bot nao autorizado", async () => {
  const deps = dependencies();
  const botMessage = message({ author: { id: "999999999999999999", bot: true } });
  const batch = new Map([[botMessage.id, botMessage]]);
  batch.last = () => botMessage;
  const channel = {
    id: channelId,
    messages: {
      fetch: async () => batch
    }
  };

  await syncChannel(channel, channelConfig, deps.value);

  assert.equal(deps.webhookCalls, 0);
  assert.equal(deps.warnings[0]?.reason, "bot_or_missing_author");
  assert.deepEqual(deps.checkpoints, [[channelId, botMessage.id]]);
});
