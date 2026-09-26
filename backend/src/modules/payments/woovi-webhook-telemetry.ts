// Observabilidade do webhook Woovi. Diferencia "o webhook nao chega" de "chega mas e
// rejeitado". Contadores em memoria por processo (zerados no restart) + uma linha de
// log estruturada por requisicao. Nunca registra payload, assinatura, headers ou
// segredos: apenas o resultado, o tipo de evento e o correlationID (= Order.id).

export const WEBHOOK_OUTCOMES = [
  "invalid_payload",
  "registration_ping",
  "not_configured",
  "invalid_signature",
  "ignored_event",
  "payment_not_found",
  "amount_mismatch",
  "transaction_mismatch",
  "manual_credit_blocked",
  "processed",
  "duplicate",
  "reversal_processed",
  "error"
] as const;

export type WebhookOutcome = (typeof WEBHOOK_OUTCOMES)[number];

type Stats = {
  since: string;
  received: number;
  lastReceivedAt: string | null;
  lastOutcome: WebhookOutcome | null;
  lastOutcomeAt: string | null;
  lastProcessedAt: string | null;
  counts: Record<WebhookOutcome, number>;
};

function emptyStats(): Stats {
  return {
    since: new Date().toISOString(),
    received: 0,
    lastReceivedAt: null,
    lastOutcome: null,
    lastOutcomeAt: null,
    lastProcessedAt: null,
    counts: Object.fromEntries(WEBHOOK_OUTCOMES.map((outcome) => [outcome, 0])) as Record<WebhookOutcome, number>
  };
}

let stats = emptyStats();

export function recordWebhookReceived() {
  stats.received += 1;
  stats.lastReceivedAt = new Date().toISOString();
}

export function recordWebhookOutcome(outcome: WebhookOutcome, detail: { event?: string | null; correlationID?: string | null; requestId?: string } = {}) {
  const now = new Date().toISOString();
  stats.counts[outcome] += 1;
  stats.lastOutcome = outcome;
  stats.lastOutcomeAt = now;
  if (outcome === "processed" || outcome === "reversal_processed") stats.lastProcessedAt = now;
  const line = {
    scope: "woovi_webhook",
    outcome,
    event: detail.event ?? null,
    correlationID: detail.correlationID ?? null,
    requestId: detail.requestId ?? null
  };
  if (outcome === "processed" || outcome === "duplicate" || outcome === "registration_ping" || outcome === "reversal_processed") {
    console.info("[woovi-webhook]", line);
  } else {
    console.warn("[woovi-webhook]", line);
  }
}

export function getWebhookStats(): Stats {
  return structuredClone(stats);
}

export function resetWebhookStatsForTests() {
  stats = emptyStats();
}
