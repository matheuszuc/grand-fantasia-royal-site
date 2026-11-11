import cron from "node-cron";

import { env } from "../../config/env.js";
import { trackScheduledOperation } from "../../utils/server-shutdown.js";
import { battlePassPremiumReconciliationService } from "./battle-pass-premium-reconciliation.service.js";

// Cron interno que reconcilia cobrancas Pix do Passe Premium com a Woovi quando o
// webhook nao chegou. Nunca lanca: em falha, loga e encerra. O lease no banco
// impede execucoes concorrentes entre instancias. Se a expressao estiver vazia no
// env, o job nao e registrado (util para dev/test).
export async function runBattlePassPremiumReconciliationJob(now = new Date()) {
  try {
    const summary = await battlePassPremiumReconciliationService.runOnce(now);
    if (summary.checked > 0) {
      console.log("battle pass premium reconciliation finished", summary);
    }
  } catch (error) {
    console.error("battle pass premium reconciliation failed", error);
  }
}

export function registerBattlePassPremiumReconciliationCron() {
  const expression = (env.BATTLE_PASS_PREMIUM_RECONCILE_CRON_EXPRESSION ?? "").trim();
  if (!expression) return;
  if (!cron.validate(expression)) {
    console.warn(
      "battle pass premium reconciliation cron: invalid BATTLE_PASS_PREMIUM_RECONCILE_CRON_EXPRESSION, cron not registered"
    );
    return;
  }
  return cron.schedule(expression, () => {
    return trackScheduledOperation(() => runBattlePassPremiumReconciliationJob(), "battle_pass_premium_reconciliation");
  }, { noOverlap: true });
}
