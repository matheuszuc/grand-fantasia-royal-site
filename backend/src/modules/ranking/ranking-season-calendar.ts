import { addDays, getDay, isSameDay, startOfMonth, subDays } from "date-fns";

export const RANKING_TIMEZONE = "America/Sao_Paulo";

// A referencia deve representar o calendario de Sao Paulo. date-fns cuida de meses,
// anos bissextos e transicao entre meses; a aritmetica aqui so encontra a segunda.
export function getFirstMondayOfMonth(referenceDate: Date) {
  const firstDay = startOfMonth(referenceDate);
  return addDays(firstDay, (1 - getDay(firstDay) + 7) % 7);
}

export function isFirstMondayOfMonth(referenceDate: Date) {
  return isSameDay(referenceDate, getFirstMondayOfMonth(referenceDate));
}

export function isSnapshotEve(referenceDate: Date) {
  return isFirstMondayOfMonth(addDays(referenceDate, 1));
}

export function expectedSnapshotDate(resetDate: Date) {
  return subDays(getFirstMondayOfMonth(resetDate), 1);
}

// node-cron agenda no fuso indicado, mas Date continua no fuso do processo. Antes de
// comparar calendario, convertemos explicitamente para a data civil de Sao Paulo.
export function toRankingCalendarDate(referenceDate: Date) {
  const parts = new Intl.DateTimeFormat("en-CA", { timeZone: RANKING_TIMEZONE, year: "numeric", month: "2-digit", day: "2-digit" }).formatToParts(referenceDate);
  const value = (type: string) => Number(parts.find((part) => part.type === type)?.value);
  return new Date(value("year"), value("month") - 1, value("day"));
}
