import assert from "node:assert/strict";
import test from "node:test";

import { syncChannel } from "../src/sync.js";

function batch(messages) {
  return new Map(messages.map((message) => [message.id, message]));
}

function rejectedMessage(id) {
  return {
    id: String(id),
    guildId: "guild",
    channelId: "channel",
    author: { id: "untrusted", bot: true },
    member: null,
    webhookId: null
  };
}

function dependencies(events, delays) {
  const checkpoints = [];
  return {
    value: {
      config: {
        guildId: "guild",
        channels: new Map([["channel", {}]]),
        allowedAuthorIds: new Set(["trusted"]),
        allowedRoleIds: new Set(),
        allowedWebhookIds: new Set()
      },
      checkpoints: {
        get: () => null,
        set: async (_channelId, messageId) => {
          checkpoints.push(messageId);
          events.push(`processed:${messageId}`);
        }
      },
      logger: {
        info: async () => undefined,
        warn: async () => undefined
      },
      sleep: async (delay) => { delays.push(delay); }
    },
    checkpoints
  };
}

test("backfill aplica backpressure e busca o proximo lote so depois de processar o atual", async () => {
  const events = [];
  const delays = [];
  const deps = dependencies(events, delays);
  const first = Array.from({ length: 100 }, (_, index) => rejectedMessage(index + 1)).reverse();
  const second = [rejectedMessage(101), rejectedMessage(102)];
  let fetches = 0;
  const channel = {
    id: "channel",
    messages: {
      fetch: async (options) => {
        fetches += 1;
        events.push(`fetch:${options.after}`);
        if (fetches === 2) assert.equal(deps.checkpoints.length, 100);
        return fetches === 1 ? batch(first) : batch(second);
      }
    }
  };

  await syncChannel(channel, {}, deps.value);

  assert.deepEqual(events.filter((event) => event.startsWith("fetch:")), ["fetch:0", "fetch:100"]);
  assert.equal(deps.checkpoints.length, 102);
  assert.deepEqual(deps.checkpoints.slice(0, 3), ["1", "2", "3"]);
  assert.deepEqual(deps.checkpoints.slice(-2), ["101", "102"]);
});

test("429 do Discord respeita Retry-After antes de repetir o lote", async () => {
  const events = [];
  const delays = [];
  const deps = dependencies(events, delays);
  let attempts = 0;
  const channel = {
    id: "channel",
    messages: {
      fetch: async () => {
        attempts += 1;
        if (attempts === 1) {
          const error = new Error("rate limited");
          error.response = { status: 429, headers: new Headers({ "retry-after": "0.025" }) };
          throw error;
        }
        return batch([rejectedMessage(1)]);
      }
    }
  };

  await syncChannel(channel, {}, deps.value);

  assert.equal(attempts, 2);
  assert.deepEqual(delays, [25]);
  assert.deepEqual(deps.checkpoints, ["1"]);
});

test("400 interrompe o historico sem avancar o checkpoint nem registrar o corpo", async () => {
  const deps = dependencies([], []);
  deps.value.config.maxRetries = 3;
  let posts = 0;
  deps.value.fetchImpl = async () => {
    posts++;
    return new Response("nao registrar", { status: 400 });
  };
  const message = { ...rejectedMessage(123), author: { id: "trusted", bot: false },
    content: "Aviso", createdTimestamp: Date.now() };
  const channel = { id: "channel", messages: { fetch: async () => batch([message]) } };
  await assert.rejects(syncChannel(channel, { contentType: "news" }, deps.value), error =>
    error.status === 400 && error.message.includes("mensagem=123") && !error.message.includes("nao registrar"));
  assert.equal(posts, 1);
  assert.deepEqual(deps.checkpoints, []);
});
