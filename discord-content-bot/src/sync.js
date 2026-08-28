import { parseDelete, parseMessage } from "./parser.js";
import { authorizeMessage } from "./message-policy.js";
import { sendWebhook } from "./webhook.js";

function ascending(messages) {
  return [...messages].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
}

function wait(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

function getRateLimitDelay(error) {
  const status = error?.status ?? error?.statusCode ?? error?.response?.status;
  if (status !== 429) return null;

  const headers = error?.response?.headers ?? error?.headers;
  const headerValue = typeof headers?.get === "function"
    ? headers.get("retry-after")
    : headers?.["retry-after"];
  const bodyValue = error?.data?.retry_after ?? error?.body?.retry_after ?? error?.rawError?.retry_after;
  const seconds = Number(headerValue ?? bodyValue);
  return Number.isFinite(seconds) && seconds >= 0 ? Math.ceil(seconds * 1_000) : 1_000;
}

async function fetchPage(channel, options, dependencies) {
  while (true) {
    try {
      return await channel.messages.fetch(options);
    } catch (error) {
      const delay = getRateLimitDelay(error);
      if (delay === null) throw error;
      await dependencies.logger.warn("Rate limit do Discord; nova tentativa agendada.", {
        channelId: channel.id,
        delay
      });
      await (dependencies.sleep ?? wait)(delay);
    }
  }
}

export async function* fetchHistoryBatches(channel, checkpoint, dependencies) {
  let after = checkpoint ?? "0";
  while (true) {
    const batch = await fetchPage(channel, { limit: 100, after }, dependencies);
    if (batch.size === 0) return;

    const ordered = ascending(batch.values());
    yield ordered;

    const next = ordered.at(-1).id;
    if (next === after || batch.size < 100) return;
    after = next;
  }
}

export async function processMessage(message, channelConfig, dependencies) {
  const authorization = authorizeMessage(message, dependencies.config);
  if (!authorization.authorized) {
    await dependencies.logger.warn("Mensagem rejeitada pela policy de autorizacao.", {
      channelId: message.channelId,
      messageId: message.id,
      reason: authorization.reason
    });
    await dependencies.checkpoints.set(message.channelId, message.id);
    return;
  }

  const payload = parseMessage(message, channelConfig);
  if (payload) {
    await sendWebhook(payload, dependencies.config, dependencies.logger, dependencies.fetchImpl);
    await dependencies.logger.info("Mensagem sincronizada.", { channelId: message.channelId, messageId: message.id });
  } else {
    await dependencies.logger.warn("Mensagem ignorada por formato invalido.", { channelId: message.channelId, messageId: message.id });
  }
  await dependencies.checkpoints.set(message.channelId, message.id);
}

export async function syncChannel(channel, channelConfig, dependencies) {
  const checkpoint = dependencies.checkpoints.get(channel.id);
  let count = 0;
  for await (const messages of fetchHistoryBatches(channel, checkpoint, dependencies)) {
    for (const message of messages) {
      await processMessage(message, channelConfig, dependencies);
      count += 1;
    }
  }
  await dependencies.logger.info("Historico processado.", { channelId: channel.id, checkpoint, count });
}

export async function processDelete(message, channelConfig, dependencies) {
  const authorization = authorizeMessage(message, dependencies.config);
  if (!authorization.authorized) {
    await dependencies.logger.warn("Exclusao rejeitada pela policy de autorizacao.", {
      channelId: message.channelId,
      messageId: message.id,
      reason: authorization.reason
    });
    return;
  }
  await sendWebhook(parseDelete(message, channelConfig), dependencies.config, dependencies.logger, dependencies.fetchImpl);
  await dependencies.logger.info("Exclusao sincronizada.", { channelId: message.channelId, messageId: message.id });
}

export async function processUpdate(message, channelConfig, dependencies) {
  const authorization = authorizeMessage(message, dependencies.config);
  if (!authorization.authorized) {
    await dependencies.logger.warn("Edicao rejeitada pela policy de autorizacao.", {
      channelId: message.channelId,
      messageId: message.id,
      reason: authorization.reason
    });
    return;
  }
  const payload = parseMessage(message, channelConfig) ?? parseDelete(message, channelConfig);
  await sendWebhook(payload, dependencies.config, dependencies.logger, dependencies.fetchImpl);
  await dependencies.logger.info("Edicao sincronizada.", {
    channelId: message.channelId,
    messageId: message.id,
    action: payload.action
  });
}
