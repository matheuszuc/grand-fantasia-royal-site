import cron from "node-cron";

import { isFirstMondayOfMonth, isSnapshotEve, RANKING_TIMEZONE, toRankingCalendarDate } from "./ranking-season-calendar.js";
import { rankingSeasonService } from "./ranking-season.service.js";

// Escolha (a): node-cron nao oferece uma expressao semanticamente portavel para
// "primeira segunda". Os jobs rodam todo dia e a funcao de calendario decide se a
// data civil de America/Sao_Paulo e a correta, inclusive quando o domingo e do mes anterior.
const SNAPSHOT_CRON = "59 23 * * *";
const RESET_CRON = "5 0 * * *";

export async function runRankingSeasonSnapshot(now = new Date()) {
  const calendarDate = toRankingCalendarDate(now);
  if (!isSnapshotEve(calendarDate)) return false;
  try {
    await rankingSeasonService.captureRankingSeasonSnapshot({ source: "automatic", initiatedBy: "cron", now });
    console.log("ranking season snapshot completed");
    return true;
  } catch (error) {
    console.error("ranking season snapshot failed", error);
    return false;
  }
}

export async function runRankingSeasonReset(now = new Date()) {
  const calendarDate = toRankingCalendarDate(now);
  if (!isFirstMondayOfMonth(calendarDate)) return false;
  try {
    await rankingSeasonService.resetRankingBaseline({ source: "automatic", initiatedBy: "cron", now });
    console.log("ranking season reset completed");
    return true;
  } catch (error) {
    console.error("ranking season reset failed", error);
    return false;
  }
}

// Registrado exclusivamente por server.ts; buildApp() tambem e usado em testes e
// nao pode deixar timers pendurados.
export function registerRankingSeasonCron() {
  return [
    cron.schedule(SNAPSHOT_CRON, () => void runRankingSeasonSnapshot(), { timezone: RANKING_TIMEZONE }),
    cron.schedule(RESET_CRON, () => void runRankingSeasonReset(), { timezone: RANKING_TIMEZONE })
  ];
}
