function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

export async function sendWebhook(payload, config, logger, fetchImpl = fetch) {
  let lastError;
  for (let attempt = 1; attempt <= config.maxRetries; attempt += 1) {
    try {
      const response = await fetchImpl(config.webhookUrl, {
        method: "POST",
        headers: { authorization: `Bearer ${config.webhookSecret}`, "content-type": "application/json" },
        body: JSON.stringify(payload),
        signal: AbortSignal.timeout(15_000)
      });
      if (response.ok) return await response.json();
      const responseBody = await response.text();
      lastError = new Error(`Webhook respondeu ${response.status}: ${responseBody.slice(0, 300)}`);
      if (response.status >= 400 && response.status < 500 && response.status !== 429) break;
    } catch (error) {
      lastError = error;
    }
    if (attempt < config.maxRetries) {
      const delay = config.retryBaseMs * 2 ** (attempt - 1);
      await logger.warn("Falha no webhook; nova tentativa agendada.", { attempt, delay, error: String(lastError) });
      await wait(delay);
    }
  }
  throw lastError ?? new Error("Falha desconhecida ao chamar webhook.");
}
