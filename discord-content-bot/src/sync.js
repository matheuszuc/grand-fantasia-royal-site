import { parseDelete, parseMessage } from "./parser.js";
import { authorizeMessage } from "./message-policy.js";
import { sendWebhook } from "./webhook.js";

function ascending(messages) {
  return [...messages].sort((a, b) => (BigInt(a.id) < BigInt(b.id) ? -1 : 1));
}

export async function fetchAllHistory(channel) {
  const messages = [];
  let before;
  do {
    const batch = await channel.messages.fetch({ limit: 100, ...(before ? { before } : {}) });
    if (batch.size === 0) break;
    messages.push(...batch.values());
    before = batch.last().id;
    if (batch.size < 100) break;
  } while (true);
  return ascending(messages);
}

export async function fetchAfterCheckpoint(channel, checkpoint) {
  const messages = [];
  let after = checkpoint;
  do {
    const batch = await channel.messages.fetch({ limit: 100, after });
    if (batch.size === 0) break;
    const ordered = ascending(batch.values());
    messages.push(...ordered);
    const next = ordered.at(-1).id;
    if (next === after || batch.size < 100) break;
    after = next;
  } while (true);
  return ascending(messages);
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
  const messages = checkpoint
    ? await fetchAfterCheckpoint(channel, checkpoint)
    : await fetchAllHistory(channel);
  await dependencies.logger.info("Historico carregado.", { channelId: channel.id, checkpoint, count: messages.length });
  for (const message of messages) await processMessage(message, channelConfig, dependencies);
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
