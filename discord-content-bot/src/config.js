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

function boundedInteger(name, raw, fallback, { min, max }) {
  const serialized = raw?.trim() || String(fallback);
  if (!/^\d+$/.test(serialized)) throw new Error(`${name} deve ser um inteiro completo.`);
  const value = Number(serialized);
  if (!Number.isSafeInteger(value) || value < min || value > max) {
    throw new Error(`${name} deve estar entre ${min} e ${max}.`);
  }
  return value;
}

function webhookUrl(env) {
  const rawUrl = required("SITE_DISCORD_CONTENT_WEBHOOK_URL", env);
  const rawOrigin = required("SITE_BACKEND_ORIGIN", env);
  let url;
  let origin;
  try {
    url = new URL(rawUrl);
    origin = new URL(rawOrigin);
  } catch {
    throw new Error("SITE_DISCORD_CONTENT_WEBHOOK_URL e SITE_BACKEND_ORIGIN devem ser URLs validas.");
  }
  const loopback = ["localhost", "127.0.0.1", "[::1]"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && loopback)) {
    throw new Error("SITE_DISCORD_CONTENT_WEBHOOK_URL deve usar HTTPS (HTTP apenas em loopback local).");
  }
  if (origin.pathname !== "/" || origin.search || origin.hash) {
    throw new Error("SITE_BACKEND_ORIGIN deve conter somente protocolo, host e porta.");
  }
  if (url.origin !== origin.origin || url.pathname !== "/webhooks/discord-content" || url.search || url.hash) {
    throw new Error("Webhook deve usar a origem oficial e o caminho /webhooks/discord-content.");
  }
  return url.href;
}

function idSet(name, raw) {
  const values = (raw ?? "")
    .split(",")
    .map((value) => value.trim())
    .filter(Boolean);
  for (const value of values) {
    if (!/^\d{15,22}$/.test(value)) throw new Error(`${name} contem um ID Discord invalido.`);
  }
  return new Set(values);
}

export function loadConfig(env = process.env) {
  const channels = new Map();
  for (const [envName, contentType, category, language] of CHANNEL_DEFINITIONS) {
    const id = required(envName, env);
    if (!/^\d{15,22}$/.test(id)) throw new Error(`${envName} deve conter um ID de canal valido.`);
    if (channels.has(id)) throw new Error(`ID de canal duplicado em ${envName}.`);
    channels.set(id, { contentType, category, language });
  }

  const allowedAuthorIds = idSet("DISCORD_CONTENT_ALLOWED_AUTHOR_IDS", env.DISCORD_CONTENT_ALLOWED_AUTHOR_IDS);
  const allowedRoleIds = idSet("DISCORD_CONTENT_ALLOWED_ROLE_IDS", env.DISCORD_CONTENT_ALLOWED_ROLE_IDS);
  const allowedWebhookIds = idSet("DISCORD_CONTENT_ALLOWED_WEBHOOK_IDS", env.DISCORD_CONTENT_ALLOWED_WEBHOOK_IDS);
  if (allowedAuthorIds.size === 0 && allowedRoleIds.size === 0 && allowedWebhookIds.size === 0) {
    throw new Error("Configure ao menos uma allowlist de autor, cargo ou webhook para conteudo Discord.");
  }

  return {
    token: required("DISCORD_BOT_TOKEN", env),
    allowedAuthorIds,
    allowedRoleIds,
    allowedWebhookIds,
    webhookUrl: webhookUrl(env),
    webhookSecret: required("DISCORD_CONTENT_WEBHOOK_SECRET", env),
    checkpointFile: env.CHECKPOINT_FILE?.trim() || "./data/checkpoints.json",
    logFile: env.LOG_FILE?.trim() || "./logs/discord-content-bot.log",
    maxRetries: boundedInteger("WEBHOOK_MAX_RETRIES", env.WEBHOOK_MAX_RETRIES, 5, { min: 1, max: 10 }),
    retryBaseMs: boundedInteger("WEBHOOK_RETRY_BASE_MS", env.WEBHOOK_RETRY_BASE_MS, 1000, { min: 100, max: 30_000 }),
    retryMaxMs: boundedInteger("WEBHOOK_RETRY_MAX_MS", env.WEBHOOK_RETRY_MAX_MS, 60_000, { min: 1_000, max: 300_000 }),
    shutdownTimeoutMs: boundedInteger("SHUTDOWN_TIMEOUT_MS", env.SHUTDOWN_TIMEOUT_MS, 15_000, { min: 1_000, max: 60_000 }),
    channels
  };
}
