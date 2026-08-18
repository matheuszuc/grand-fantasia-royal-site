import cron from "node-cron";

import { rankingSeasonService } from "./ranking-season.service.js";

// 00:05 do primeiro dia de cada mes, horario oficial do projeto. O reset grava o
// Top 50 da season encerrada e depois atualiza os baselines na mesma transacao.
const RANKING_SEASON_CRON = "5 0 1 * *";

export async function runRankingSeasonReset(now = new Date()) {
  try {
    const result = await rankingSeasonService.resetRankingSeason({ source: "automatic", initiatedBy: "cron", now });
    console.log("ranking season reset completed", result);
  } catch (error) {
    console.error("ranking season reset failed", error);
  }
}

// Registrado exclusivamente por server.ts; buildApp() tambem e usado em testes e
// nao pode deixar timers pendurados.
export function registerRankingSeasonCron() {
  cron.schedule(RANKING_SEASON_CRON, () => void runRankingSeasonReset(), { timezone: "America/Sao_Paulo" });
}
