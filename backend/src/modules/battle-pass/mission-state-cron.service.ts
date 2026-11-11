import cron from "node-cron";

import { env } from "../../config/env.js";
import { trackScheduledOperation } from "../../utils/server-shutdown.js";
import { missionStateService } from "./mission-state.service.js";

// Cron interno que faz polling do estado das missoes elegiveis do Passe direto no
// banco do jogo (funcao somente-leitura public.mission_get) e credita XP quando uma
// missao passa para "Complete". Substitui o webhook do antigo processo externo
// gf-mission-watcher. Nunca lanca: em falha, loga e encerra.
export async function runMissionStateJob() {
  try {
    const summary = await missionStateService.runCheck();
    if (summary.completionsDetected > 0 || summary.errors > 0 || summary.interruptedByShutdown) {
      console.log("mission state cron finished", summary);
    }
  } catch (error) {
    console.error("mission state cron failed", error);
  }
}

export function registerMissionStateCron() {
  const expression = (env.BATTLE_PASS_MISSION_CRON_EXPRESSION ?? "").trim();
  if (!expression) return;
  if (!cron.validate(expression)) {
    console.warn("mission state cron: invalid BATTLE_PASS_MISSION_CRON_EXPRESSION, cron not registered");
    return;
  }
  // noOverlap: o intervalo e curto (2 min) e uma passada varre todos os personagens
  // x missoes; sem isso duas execucoes poderiam se sobrepor em bases grandes.
  return cron.schedule(
    expression,
    () => {
      return trackScheduledOperation(() => runMissionStateJob(), "mission_state");
    },
    { noOverlap: true }
  );
}
