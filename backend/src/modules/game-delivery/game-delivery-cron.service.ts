import cron from "node-cron";

import { env } from "../../config/env.js";
import { trackScheduledOperation } from "../../utils/server-shutdown.js";
import { gameDeliveryService } from "./game-delivery.service.js";

export async function runGameDeliveryJob() {
  try {
    const processed = await gameDeliveryService.processPendingDeliveries();
    if (processed.length > 0) {
      console.log("game delivery cron finished", { processed: processed.length });
    }
    return processed;
  } catch (error) {
    console.error("game delivery cron failed", error);
    return [];
  }
}

// Registrado exclusivamente em server.ts. O task retornado permite que o processo
// interrompa e destrua o timer durante o shutdown, sem deixar handles pendurados.
export function registerGameDeliveryCron() {
  const expression = (env.GAME_DELIVERY_CRON_EXPRESSION ?? "").trim();
  if (!expression) return;
  if (!cron.validate(expression)) {
    console.warn("game delivery cron: invalid GAME_DELIVERY_CRON_EXPRESSION, cron not registered");
    return;
  }

  return cron.schedule(expression, () => void trackScheduledOperation(() => runGameDeliveryJob(), "game_delivery"), {
    noOverlap: true
  });
}
