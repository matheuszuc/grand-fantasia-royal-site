export const BATTLE_PASS_TOTAL_LEVELS = 25;
export const BATTLE_PASS_TRACKS = ["FREE", "PREMIUM"] as const;
export const BATTLE_PASS_REWARD_TYPE_ITEM = "ITEM";
export const BATTLE_PASS_TIME_ZONE = "America/Sao_Paulo";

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
