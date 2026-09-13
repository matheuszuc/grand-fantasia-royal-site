import type { SecuritySeverity } from "./security-event-classification.js";

export type RiskFactorCode =
  | "REPEATED_IP_FAILURES"
  | "MULTI_ACCOUNT_IP"
  | "MULTI_IP_ACCOUNT"
  | "CONSECUTIVE_FAILURES"
  | "ACCOUNT_LOCKED"
  | "RATE_LIMIT_TRIGGERED"
  | "CSRF_ORIGIN_FAILURE"
  | "REPEATED_RECAPTCHA";

export type RiskSignalCounts = Record<RiskFactorCode, number>;

const RISK_FACTORS: Array<{ code: RiskFactorCode; label: string; points: number }> = [
  { code: "REPEATED_IP_FAILURES", label: "IP com falhas de login repetidas", points: 15 },
  { code: "MULTI_ACCOUNT_IP", label: "Mesmo IP tentou várias contas conhecidas", points: 25 },
  { code: "MULTI_IP_ACCOUNT", label: "Conta recebeu tentativas de vários IPs", points: 25 },
  { code: "CONSECUTIVE_FAILURES", label: "Sequência de falhas do mesmo IP", points: 20 },
  { code: "ACCOUNT_LOCKED", label: "Bloqueio de conta acionado", points: 20 },
  { code: "RATE_LIMIT_TRIGGERED", label: "Rate limit acionado", points: 10 },
  { code: "CSRF_ORIGIN_FAILURE", label: "Falha de CSRF ou origem", points: 15 },
  { code: "REPEATED_RECAPTCHA", label: "Rejeições repetidas de reCAPTCHA", points: 10 }
];

export function severityFromScore(score: number): SecuritySeverity {
  if (score >= 70) return "critical";
  if (score >= 40) return "high";
  if (score >= 20) return "medium";
  return "low";
}

// O score mede presença de sinais verificáveis, e não volume ilimitado. Cada fator soma uma
// vez quando existe ao menos uma ocorrência; count informa quantas entidades/correlações o
// produziram. Isso evita que um único emissor ruidoso domine o dia. A soma é limitada a 100.
export function calculateDailyRisk(signals: Partial<RiskSignalCounts>) {
  const factors = RISK_FACTORS
    .filter((factor) => (signals[factor.code] ?? 0) > 0)
    .map((factor) => ({ ...factor, count: signals[factor.code] ?? 0 }));
  const score = Math.min(100, factors.reduce((sum, factor) => sum + factor.points, 0));

  return { level: severityFromScore(score), score, factors };
}

export function calculateIpRisk(input: {
  loginFailures: number;
  distinctKnownAccounts: number;
  accountLocks: number;
  rateLimits: number;
  recaptchaRejections: number;
  csrfOriginFailures: number;
}) {
  let score = input.loginFailures >= 7 ? 60 : input.loginFailures >= 5 ? 40 : input.loginFailures >= 3 ? 20 : 0;
  if (input.distinctKnownAccounts >= 5) score += 30;
  if (input.accountLocks > 0) score += 15;
  if (input.rateLimits > 0) score += 15;
  if (input.recaptchaRejections >= 10) score += 10;
  if (input.csrfOriginFailures > 0) score += 20;
  score = Math.min(100, score);
  return { score, severity: severityFromScore(score) };
}

export function calculateAccountRisk(input: {
  loginFailures: number;
  distinctIpHashes: number;
  accountLocks: number;
}) {
  let score = input.loginFailures >= 7 ? 60 : input.loginFailures >= 3 ? 35 : input.loginFailures > 0 ? 10 : 0;
  if (input.distinctIpHashes >= 4) score += 35;
  if (input.accountLocks > 0) score += 25;
  score = Math.min(100, score);
  return { score, severity: severityFromScore(score) };
}
