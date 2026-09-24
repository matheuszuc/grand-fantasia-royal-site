import { env } from "../../config/env.js";

export const BATTLE_PASS_TOTAL_LEVELS = env.BATTLE_PASS_MAX_LEVEL;
export const BATTLE_PASS_XP_PER_LEVEL = env.BATTLE_PASS_XP_PER_LEVEL;
export const BATTLE_PASS_SITE_VISIT_XP = env.BATTLE_PASS_SITE_VISIT_XP;

// XP por fonte, calibrado para ~7min/missao PvE, ~30min/missao PvP (2-4 partidas
// de ~10min) e ~10min/vitoria de Arena, visando ~300 XP por sessao tipica (4 PvE +
// 1 PvP) e temporada completa (2500 XP / 25 niveis) em ~2 semanas jogando 3-4x/semana.
// Bloco de Arena (5 vitorias = ~50min) e propositalmente a rota menos eficiente por
// minuto: e alternativa para classes de suporte que nao contam kills em PvP, nao
// deve ser a forma mais rapida de progredir.
export const PVE_MISSION_XP = 25;
export const PVP_MISSION_XP = 200;
export const ARENA_WIN_BLOCK_XP = 125;

// mission_id (watcher externo) -> XP concedido. 8011-8014 = missoes PvE repetiveis
// (~7min cada); 8010 = missao PvP "matar 20 pessoas" (~30min).
export const MISSION_XP_BY_ID: Record<number, number> = {
  8011: PVE_MISSION_XP,
  8012: PVE_MISSION_XP,
  8013: PVE_MISSION_XP,
  8014: PVE_MISSION_XP,
  8010: PVP_MISSION_XP
};

export const BATTLE_PASS_TRACKS = ["FREE", "PREMIUM"] as const;
export const BATTLE_PASS_REWARD_TYPE_ITEM = "ITEM";
// Preco fixo do Passe Premium por temporada, em centavos (R$50,00).
export const BATTLE_PASS_PREMIUM_PRICE_CENTS = 5000;
// Valor de Order.rewardType usado para distinguir pedidos do Passe Premium dos
// pedidos de Royal Coin ("AP"). Order.rewardAmount para esses pedidos e um
// sentinela positivo (1), pois nao representa quantidade de moeda.
export const BATTLE_PASS_PREMIUM_REWARD_TYPE = "BATTLE_PASS_PREMIUM";
export const BATTLE_PASS_PREMIUM_REWARD_AMOUNT = 1;
// Payment.failureReason de um segundo pagamento confirmado para um Premium ja ativo.
export const BATTLE_PASS_PREMIUM_DUPLICATE_PAYMENT_REASON = "duplicate_battle_pass_premium_payment";
// Pedidos Premium ainda nao resolvidos: bloqueiam a criacao de uma nova cobranca.
export const BATTLE_PASS_PREMIUM_OPEN_ORDER_STATUSES = ["pending_payment", "approved_held"] as const;
export const BATTLE_PASS_TIME_ZONE = "America/Sao_Paulo";
export type BattlePassTrack = (typeof BATTLE_PASS_TRACKS)[number];
export type BattlePassRewardState =
  | "CLAIMED"
  | "AVAILABLE"
  | "LOCKED"
  | "PREMIUM_REQUIRED";

export type BattlePassClaimBlockedReason =
  | "NONE"
  | "DISCORD_REQUIRED"
  | "NOT_STARTED"
  | "PREMIUM_REQUIRED"
  | "LEVEL_LOCKED"
  | "ALREADY_CLAIMED"
  | "GAME_ACCOUNT_REQUIRED";

export function getSaoPauloYearMonth(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone: BATTLE_PASS_TIME_ZONE,
    year: "numeric",
    month: "numeric"
  }).formatToParts(now);

  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    year: Number(values.year),
    month: Number(values.month)
  };
}

export function getSaoPauloMonthRange(year: number, month: number) {
  const monthToken = String(month).padStart(2, "0");
  const nextYear = month === 12 ? year + 1 : year;
  const nextMonth = month === 12 ? 1 : month + 1;
  const nextMonthToken = String(nextMonth).padStart(2, "0");

  // Brasilia permanece em UTC-03:00 desde o fim do horario de verao em 2019.
  return {
    startsAt: new Date(`${year}-${monthToken}-01T00:00:00-03:00`),
    endsAt: new Date(`${nextYear}-${nextMonthToken}-01T00:00:00-03:00`)
  };
}

export function getSaoPauloDateKey(now = new Date()) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: BATTLE_PASS_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(now);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return `${values.year}-${values.month}-${values.day}`;
}

export function toDatabaseDate(dateKey: string) {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

export function isBattlePassLevel(level: number) {
  return Number.isInteger(level) && level >= 1 && level <= BATTLE_PASS_TOTAL_LEVELS;
}

export function calculateBattlePassLevel(currentXp: number) {
  if (currentXp >= BATTLE_PASS_TOTAL_LEVELS * BATTLE_PASS_XP_PER_LEVEL) {
    return BATTLE_PASS_TOTAL_LEVELS;
  }

  return Math.min(
    BATTLE_PASS_TOTAL_LEVELS,
    Math.floor(Math.max(0, currentXp) / BATTLE_PASS_XP_PER_LEVEL) + 1
  );
}

export function calculateBattlePassProgress(currentXp: number) {
  const cappedXp = Math.min(
    Math.max(0, currentXp),
    BATTLE_PASS_TOTAL_LEVELS * BATTLE_PASS_XP_PER_LEVEL
  );
  const currentLevel = calculateBattlePassLevel(cappedXp);
  const completedXpForLevel = currentLevel >= BATTLE_PASS_TOTAL_LEVELS
    ? (BATTLE_PASS_TOTAL_LEVELS - 1) * BATTLE_PASS_XP_PER_LEVEL
    : (currentLevel - 1) * BATTLE_PASS_XP_PER_LEVEL;
  const currentLevelXp = Math.min(
    BATTLE_PASS_XP_PER_LEVEL,
    Math.max(0, cappedXp - completedXpForLevel)
  );

  return {
    currentXp: cappedXp,
    currentLevel,
    currentLevelXp,
    xpToNextLevel: currentLevel >= BATTLE_PASS_TOTAL_LEVELS
      ? 0
      : BATTLE_PASS_XP_PER_LEVEL - currentLevelXp,
    xpPerLevel: BATTLE_PASS_XP_PER_LEVEL,
    maxLevel: BATTLE_PASS_TOTAL_LEVELS
  };
}

export function hasBattlePassDiscordRequirement(discordUserId: string | null | undefined) {
  return typeof discordUserId === "string" && discordUserId.length > 0;
}

export function getBattlePassRewardState(input: {
  claimed: boolean;
  level: number;
  track: BattlePassTrack;
  currentLevel: number;
  premiumActive: boolean;
}): BattlePassRewardState {
  if (input.claimed) return "CLAIMED";
  if (input.level > input.currentLevel) return "LOCKED";
  if (input.track === "PREMIUM" && !input.premiumActive) return "PREMIUM_REQUIRED";
  return "AVAILABLE";
}

export function getBattlePassClaimBlockedReason(input: {
  claimed: boolean;
  discordLinked: boolean;
  gameAccountLinked: boolean;
  started: boolean;
  level: number;
  track: BattlePassTrack;
  currentLevel: number;
  premiumActive: boolean;
}): BattlePassClaimBlockedReason {
  if (input.claimed) return "ALREADY_CLAIMED";
  if (!input.discordLinked) return "DISCORD_REQUIRED";
  if (!input.started) return "NOT_STARTED";
  if (input.level > input.currentLevel) return "LEVEL_LOCKED";
  if (input.track === "PREMIUM" && !input.premiumActive) return "PREMIUM_REQUIRED";
  if (!input.gameAccountLinked) return "GAME_ACCOUNT_REQUIRED";
  return "NONE";
}
