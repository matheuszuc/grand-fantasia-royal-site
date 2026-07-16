export {
  DAILY_LOGIN_DEFAULT_ITEM_ID,
  DAILY_LOGIN_DEFAULT_QUANTITY,
  DAILY_LOGIN_DEFAULT_REWARD_TYPE,
  DAILY_LOGIN_TIME_ZONE,
  DAILY_LOGIN_TOTAL_DAYS,
  buildDefaultDailyLoginRewards
} from "./daily-login.config.js";

import {
  DAILY_LOGIN_TIME_ZONE,
  DAILY_LOGIN_TOTAL_DAYS
} from "./daily-login.config.js";

type VisitProgressInput = {
  currentDay: number;
  lastVisitDateKey: string | null;
  todayKey: string;
  totalDays?: number;
};

type VisitProgressResult = {
  advanced: boolean;
  currentDay: number;
};

function getSaoPauloParts(date: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", {
    timeZone: DAILY_LOGIN_TIME_ZONE,
    year: "numeric",
    month: "2-digit",
    day: "2-digit"
  }).formatToParts(date);
  const values = Object.fromEntries(parts.map((part) => [part.type, part.value]));

  return {
    year: Number(values.year),
    month: Number(values.month),
    day: Number(values.day)
  };
}

export function getSaoPauloDateKey(date = new Date()) {
  const parts = getSaoPauloParts(date);

  return `${parts.year}-${String(parts.month).padStart(2, "0")}-${String(parts.day).padStart(2, "0")}`;
}

export function getSaoPauloYearMonth(date = new Date()) {
  const parts = getSaoPauloParts(date);

  return {
    year: parts.year,
    month: parts.month
  };
}

export function toDatabaseDate(dateKey: string) {
  return new Date(`${dateKey}T00:00:00.000Z`);
}

export function fromDatabaseDate(date: Date | null | undefined) {
  return date ? date.toISOString().slice(0, 10) : null;
}

export function getSaoPauloMonthRange(year: number, month: number) {
  const startsAt = new Date(Date.UTC(year, month - 1, 1, 3, 0, 0, 0));
  const endsAt = new Date(Date.UTC(month === 12 ? year + 1 : year, month === 12 ? 0 : month, 1, 3, 0, 0, 0));

  return {
    startsAt,
    endsAt
  };
}

export function applyDailyVisitProgress(input: VisitProgressInput): VisitProgressResult {
  const totalDays = input.totalDays ?? DAILY_LOGIN_TOTAL_DAYS;

  if (input.lastVisitDateKey === input.todayKey) {
    return {
      advanced: false,
      currentDay: input.currentDay
    };
  }

  return {
    advanced: input.currentDay < totalDays,
    currentDay: Math.min(input.currentDay + 1, totalDays)
  };
}

export function assertDailyLoginDay(day: number) {
  return Number.isInteger(day) && day >= 1 && day <= DAILY_LOGIN_TOTAL_DAYS;
}

export function hasDailyLoginDiscordRequirement(discordUserId: string | null | undefined) {
  return typeof discordUserId === "string" && discordUserId.length > 0;
}

export function getDailyLoginRewardState(
  day: number,
  currentDay: number,
  claimedDays: Set<number>
) {
  if (claimedDays.has(day)) {
    return "CLAIMED" as const;
  }

  return day <= currentDay ? ("AVAILABLE" as const) : ("LOCKED" as const);
}
