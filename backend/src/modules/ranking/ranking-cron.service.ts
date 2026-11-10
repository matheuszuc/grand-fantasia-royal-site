import cron from "node-cron";

import { trackScheduledOperation } from "../../utils/server-shutdown.js";
import { isSnapshotEve, RANKING_TIMEZONE, toRankingCalendarDate } from "./ranking-season-calendar.js";
import { rankingSeasonService } from "./ranking-season.service.js";

// Escolha (a): node-cron nao oferece uma expressao semanticamente portavel para
// "primeira segunda". A foto de domingo roda todo dia e a funcao de calendario decide se a
// data civil de America/Sao_Paulo e a correta, inclusive quando o domingo e do mes anterior.
const SNAPSHOT_CRON = "59 23 * * *";
const OBSERVATION_CRON = "*/5 * * * *";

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

// Nao existe reset automatico do Hall da Fama: a season so e zerada pelo reset manual
// (POST /api/admin/ranking/reset-season). A leitura periodica apenas acumula os pontos
// quando a arena do jogo zera; a deteccao e por queda dos contadores, sem calendario.
export async function runRankingArenaObservation(now = new Date()) {
  try {
    const result = await rankingSeasonService.observeArenaCounters({ now });
    if (result) {
      console.log(
        `ranking arena observation: characters=${result.characters} updated=${result.updated} ` +
        `created=${result.created} initialized=${result.initialized} resets=${result.resets}`
      );
    }
    return result;
  } catch (error) {
    console.error("ranking arena observation failed", error);
    return null;
  }
}

// Registrado exclusivamente por server.ts; buildApp() tambem e usado em testes e
// nao pode deixar timers pendurados.
export function registerRankingSeasonCron() {
  return [
    cron.schedule(SNAPSHOT_CRON, () => void trackScheduledOperation(() => runRankingSeasonSnapshot(), "ranking_season_snapshot"), { timezone: RANKING_TIMEZONE }),
    cron.schedule(OBSERVATION_CRON, () => void trackScheduledOperation(() => runRankingArenaObservation(), "ranking_arena_observation"), { timezone: RANKING_TIMEZONE })
  ];
}
