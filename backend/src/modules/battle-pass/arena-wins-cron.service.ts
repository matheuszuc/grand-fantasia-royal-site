import cron from "node-cron";

import { env } from "../../config/env.js";
import { trackScheduledOperation } from "../../utils/server-shutdown.js";
import { arenaWinsService } from "./arena-wins.service.js";

// Cron interno que executa a checagem de vitorias de Arena periodicamente. Nunca
// lanca: em falha, loga e encerra para nao travar o servidor. Se a expressao cron
// estiver vazia no env, o job nao e registrado (util para dev/test).
export async function runArenaWinsJob(now = new Date()) {
  try {
    const summary = await arenaWinsService.runCheck(now);
    if (summary.blocksGranted > 0 || summary.errors > 0) {
      console.log("arena wins cron finished", summary);
    }
  } catch (error) {
    console.error("arena wins cron failed", error);
  }
}

export function registerArenaWinsCron() {
  const expression = (env.BATTLE_PASS_ARENA_CRON_EXPRESSION ?? "").trim();
  if (!expression) return;
  if (!cron.validate(expression)) {
    console.warn("arena wins cron: invalid BATTLE_PASS_ARENA_CRON_EXPRESSION, cron not registered");
    return;
  }
  return cron.schedule(expression, () => {
    return trackScheduledOperation(() => runArenaWinsJob(), "arena_wins");
  });
}
