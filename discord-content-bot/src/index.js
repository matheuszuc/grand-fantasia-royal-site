import "dotenv/config";
import { Client, GatewayIntentBits, Partials } from "discord.js";

import { CheckpointStore } from "./checkpoint.js";
import { loadConfig } from "./config.js";
import { createLogger } from "./logger.js";
import { processDelete, processMessage, processUpdate, syncChannel } from "./sync.js";

const config = loadConfig();
const logger = createLogger(config.logFile);
const checkpoints = new CheckpointStore(config.checkpointFile);
const dependencies = { config, logger, checkpoints };
const channelQueues = new Map();

function enqueue(channelId, description, messageId, task) {
  const previous = channelQueues.get(channelId) ?? Promise.resolve();
  const next = previous.then(task, task).catch((error) =>
    logger.error(`Falha ao ${description}.`, { messageId, error: String(error) })
  );
  channelQueues.set(channelId, next);
  void next.finally(() => { if (channelQueues.get(channelId) === next) channelQueues.delete(channelId); });
  return next;
}

const client = new Client({
  intents: [GatewayIntentBits.Guilds, GatewayIntentBits.GuildMessages, GatewayIntentBits.MessageContent],
  partials: [Partials.Channel, Partials.Message]
});

client.once("ready", async () => {
  try {
    await checkpoints.load();
    for (const [channelId, channelConfig] of config.channels) {
      const channel = await client.channels.fetch(channelId);
      if (!channel?.isTextBased() || !channel.messages) throw new Error(`Canal ${channelId} nao e um canal de texto acessivel.`);
      const initialization = syncChannel(channel, channelConfig, dependencies);
      channelQueues.set(channelId, initialization);
      try { await initialization; }
      finally { if (channelQueues.get(channelId) === initialization) channelQueues.delete(channelId); }
    }
    await logger.info("Historico sincronizado; escuta em tempo real ativa.", { bot: client.user.tag });
  } catch (error) {
    await logger.error("Falha ao inicializar sincronizacao.", { error: String(error) });
    process.exitCode = 1;
    client.destroy();
  }
});

client.on("messageCreate", async (message) => {
  const channelConfig = config.channels.get(message.channelId);
  if (!channelConfig || message.author?.bot) return;
  await enqueue(message.channelId, "sincronizar nova mensagem", message.id, () => processMessage(message, channelConfig, dependencies));
});

client.on("messageUpdate", async (_oldMessage, partial) => {
  const channelConfig = config.channels.get(partial.channelId);
  if (!channelConfig) return;
  await enqueue(partial.channelId, "sincronizar edicao", partial.id, async () => {
    const message = partial.partial ? await partial.fetch() : partial;
    if (!message.author?.bot) await processUpdate(message, channelConfig, dependencies);
  });
});

client.on("messageDelete", async (message) => {
  const channelConfig = config.channels.get(message.channelId);
  if (!channelConfig) return;
  await enqueue(message.channelId, "sincronizar exclusao", message.id, () => processDelete(message, channelConfig, dependencies));
});

client.on("error", (error) => { void logger.error("Erro do cliente Discord.", { error: String(error) }); });

for (const signal of ["SIGINT", "SIGTERM"]) {
  process.on(signal, () => { client.destroy(); process.exit(0); });
}

await client.login(config.token);
