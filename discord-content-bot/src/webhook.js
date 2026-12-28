function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

export function retryAfterMs(value, now = Date.now()) {
  if (!value) return 0;
  const seconds = Number(value);
  if (Number.isFinite(seconds) && seconds >= 0) return Math.ceil(seconds * 1000);
  const date = Date.parse(value);
  return Number.isFinite(date) ? Math.max(0, date - now) : 0;
}

export class WebhookRejectedError extends Error {
  constructor(status, payload) {
    super(`Webhook respondeu ${status} (tipo=${payload.contentType}, mensagem=${payload.discordMessageId}).`);
    this.status = status;
  }
}

export async function sendWebhook(payload, config, logger, fetchImpl = fetch, sleep = wait, random = Math.random) {
  let lastError;
  for (let attempt = 1; attempt <= config.maxRetries; attempt += 1) {
    let serverDelay = 0;
    try {
      const response = await fetchImpl(config.webhookUrl, {
        method: "POST",
        headers: { authorization: `Bearer ${config.webhookSecret}`, "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000)
      });
      if (response.ok) return await response.json();
      await response.body?.cancel();
      if (response.status >= 400 && response.status < 500 && response.status !== 429) {
        lastError = new WebhookRejectedError(response.status, payload);
        break;
      }
      lastError = new Error(`Webhook respondeu ${response.status}.`);
      if (response.status === 429) serverDelay = retryAfterMs(response.headers.get("retry-after"));
    } catch (error) {
      lastError = error;
    }
    if (attempt < config.maxRetries) {
      const localBackoff = config.retryBaseMs * 2 ** (attempt - 1);
      const jitteredBackoff = Math.ceil(localBackoff * (1 + random() * 0.25));
      const delay = Math.min(config.retryMaxMs ?? 60_000, Math.max(serverDelay, jitteredBackoff));
      await logger.warn("Falha no webhook; nova tentativa agendada.", { attempt, delay, error: String(lastError) });
      await sleep(delay);
    }
  }
  throw lastError ?? new Error("Falha desconhecida ao chamar webhook.");
}
