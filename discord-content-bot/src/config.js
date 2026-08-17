const CHANNEL_DEFINITIONS = [
  ["DISCORD_ANNOUNCEMENT_PT_BR_CHANNEL_ID", "news", "anuncio", "pt-BR"],
  ["DISCORD_ANNOUNCEMENT_EN_US_CHANNEL_ID", "news", "anuncio", "en-US"],
  ["DISCORD_ANNOUNCEMENT_ES_CHANNEL_ID", "news", "anuncio", "es"],
  ["DISCORD_ANNOUNCEMENT_FR_CHANNEL_ID", "news", "anuncio", "fr"],
  ["DISCORD_EVENT_PT_BR_CHANNEL_ID", "news", "evento", "pt-BR"],
  ["DISCORD_EVENT_EN_US_CHANNEL_ID", "news", "evento", "en-US"],
  ["DISCORD_EVENT_ES_CHANNEL_ID", "news", "evento", "es"],
  ["DISCORD_EVENT_FR_CHANNEL_ID", "news", "evento", "fr"],
  ["DISCORD_VIDEO_CHANNEL_ID", "video", null, null]
];

function required(name, env) {
  const value = env[name]?.trim();
  if (!value) throw new Error(`Variavel obrigatoria ausente: ${name}`);
  return value;
}

function positiveInteger(name, raw, fallback) {
  const value = Number.parseInt(raw || String(fallback), 10);
  if (!Number.isInteger(value) || value < 1) throw new Error(`${name} deve ser um inteiro positivo.`);
  return value;
}

export function loadConfig(env = process.env) {
  const channels = new Map();
  for (const [envName, contentType, category, language] of CHANNEL_DEFINITIONS) {
    const id = required(envName, env);
    if (!/^\d{15,22}$/.test(id)) throw new Error(`${envName} deve conter um ID de canal valido.`);
    if (channels.has(id)) throw new Error(`ID de canal duplicado em ${envName}.`);
    channels.set(id, { contentType, category, language });
  }

  return {
    token: required("DISCORD_BOT_TOKEN", env),
    webhookUrl: required("SITE_DISCORD_CONTENT_WEBHOOK_URL", env),
    webhookSecret: required("DISCORD_CONTENT_WEBHOOK_SECRET", env),
    checkpointFile: env.CHECKPOINT_FILE?.trim() || "./data/checkpoints.json",
    logFile: env.LOG_FILE?.trim() || "./logs/discord-content-bot.log",
    maxRetries: positiveInteger("WEBHOOK_MAX_RETRIES", env.WEBHOOK_MAX_RETRIES, 5),
    retryBaseMs: positiveInteger("WEBHOOK_RETRY_BASE_MS", env.WEBHOOK_RETRY_BASE_MS, 1000),
    channels
  };
}
