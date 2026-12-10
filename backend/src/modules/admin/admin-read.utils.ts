import type { Prisma } from "@prisma/client";

const SENSITIVE_KEY_PATTERN = /password|secret|token|confirmationcode|apikey|cookie|authorization|hash/i;

export type AdminGameDeliverySource = "daily_login" | "battle_pass" | "reward_scale" | "credit_purchase";

export function getGameDeliverySourceFilter(source?: AdminGameDeliverySource): Prisma.GameDeliveryWhereInput {
  if (source === "daily_login") return { idempotencyKey: { startsWith: "game-daily-login:" } };
  // Passe de Batalha saiu do site: so entregas historicas, identificadas pela chave.
  if (source === "battle_pass") return { idempotencyKey: { startsWith: "game-battle-pass:" } };
  if (source === "reward_scale") return { rewardTierClaimId: { not: null } };
  if (source === "credit_purchase") return { orderId: { not: null }, type: "CREDIT_AP" };
  return {};
}

export function getGameDeliverySource(delivery: {
  idempotencyKey: string;
  rewardTierClaimId: string | null;
  orderId: string | null;
  type: string;
}) {
  if (delivery.idempotencyKey.startsWith("game-battle-pass:")) return "battle_pass";
  if (delivery.idempotencyKey.startsWith("game-daily-login:")) return "daily_login";
  if (delivery.rewardTierClaimId) return "reward_scale";
  if (delivery.orderId) return "credit_purchase";
  return delivery.type.toLowerCase();
}

// Entregas historicas do Passe: nivel e trilha estao na chave
// "game-battle-pass:season:<id>:level:<n>:track:<FREE|PREMIUM>:user:<id>".
export function getLegacyBattlePassDeliveryInfo(idempotencyKey: string) {
  const match = /^game-battle-pass:season:[^:]+:level:(\d+):track:([A-Z]+):/.exec(idempotencyKey);
  return match ? { level: Number(match[1]), track: match[2] ?? null } : { level: null, track: null };
}

export function getPagination(page: number, pageSize: number) {
  return {
    skip: (page - 1) * pageSize,
    take: pageSize
  };
}

export function toPagination(page: number, pageSize: number, total: number) {
  return {
    page,
    pageSize,
    total,
    totalPages: Math.max(1, Math.ceil(total / pageSize))
  };
}

export function getSaoPauloMonthRange(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: "America/Sao_Paulo",
    year: "numeric",
    month: "numeric"
  }).formatToParts(now);
  const year = Number(parts.find((part) => part.type === "year")?.value);
  const month = Number(parts.find((part) => part.type === "month")?.value);

  return {
    year,
    month,
    start: new Date(Date.UTC(year, month - 1, 1, 3)),
    end: new Date(Date.UTC(year, month, 1, 3))
  };
}

export function maskIpAddress(ip: string | null) {
  if (!ip) return null;
  if (ip.includes(":")) {
    const groups = ip.split(":").filter(Boolean);
    return `${groups.slice(0, 2).join(":")}:****`;
  }

  const octets = ip.split(".");
  return octets.length === 4 ? `${octets[0]}.${octets[1]}.***.***` : "***";
}

export function endOfUtcDay(date: Date) {
  return new Date(date.getTime() + 24 * 60 * 60 * 1000 - 1);
}

export function sanitizeAuditMetadata(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(sanitizeAuditMetadata);
  }

  if (value && typeof value === "object") {
    return Object.fromEntries(
      Object.entries(value).map(([key, nested]) => [
        key,
        SENSITIVE_KEY_PATTERN.test(key) ? "[REDACTED]" : sanitizeAuditMetadata(nested)
      ])
    );
  }

  return value;
}
