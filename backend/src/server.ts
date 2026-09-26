import type { ScheduledTask } from "node-cron";

import { env, serverHost } from "./config/env.js";
import { buildApp } from "./app.js";
import { registerArenaWinsCron } from "./modules/battle-pass/arena-wins-cron.service.js";
import { registerMissionStateCron } from "./modules/battle-pass/mission-state-cron.service.js";
import { registerBattlePassPremiumReconciliationCron } from "./modules/battle-pass/battle-pass-premium-reconciliation-cron.service.js";
import { registerWooviPaymentReconciliationCron } from "./modules/orders/woovi-payment-reconciliation.service.js";
import { registerInvitationActivityCron } from "./modules/invitations/invitation-activity-cron.service.js";
import { registerRankingSeasonCron } from "./modules/ranking/ranking-cron.service.js";
import { registerGameDeliveryCron } from "./modules/game-delivery/game-delivery-cron.service.js";
import { stopScheduledTasks } from "./utils/scheduled-task-shutdown.js";
import { registerDataRetentionCron } from "./modules/security/data-retention-cron.service.js";

async function start() {
  const app = await buildApp();

  try {
    await app.listen({
      host: serverHost,
      port: env.PORT
    });
  } catch (error) {
    app.log.error(error, "Failed to start server");
    process.exit(1);
  }

  // Cron interno de vitorias de Arena: gerencia baseline mensal por usuario e concede
  // blocos do Passe de Batalha a cada N vitorias novas (configurado via env). So
  // registrado no processo real do servidor (nunca em buildApp(), usado pelos testes).
  const scheduledTasks: ScheduledTask[] = [];
  const arenaTask = registerArenaWinsCron();
  // Polling do estado de missoes do Passe (le public.mission_get no banco do jogo).
  // Tambem so aqui, nunca em buildApp().
  const missionStateTask = registerMissionStateCron();
  const invitationTask = registerInvitationActivityCron();
  const gameDeliveryTask = registerGameDeliveryCron();
  const dataRetentionTask = registerDataRetentionCron();
  // Reconciliacao Pix do Passe Premium com a Woovi (pagamentos sem webhook).
  const premiumReconciliationTask = registerBattlePassPremiumReconciliationCron();
  // Reconciliacao geral Woovi (Royal Coin). Desabilitada por padrao (env vazia).
  const wooviReconciliationTask = registerWooviPaymentReconciliationCron();
  if (arenaTask) scheduledTasks.push(arenaTask);
  if (missionStateTask) scheduledTasks.push(missionStateTask);
  if (invitationTask) scheduledTasks.push(invitationTask);
  if (gameDeliveryTask) scheduledTasks.push(gameDeliveryTask);
  if (dataRetentionTask) scheduledTasks.push(dataRetentionTask);
  if (premiumReconciliationTask) scheduledTasks.push(premiumReconciliationTask);
  if (wooviReconciliationTask) scheduledTasks.push(wooviReconciliationTask);
  scheduledTasks.push(...registerRankingSeasonCron());

  let shuttingDown = false;
  const shutdown = async (signal: string) => {
    if (shuttingDown) return;
    shuttingDown = true;
    app.log.info({ signal }, "Shutting down server");
    await stopScheduledTasks(scheduledTasks);
    await app.close();
  };

  process.once("SIGTERM", () => void shutdown("SIGTERM"));
  process.once("SIGINT", () => void shutdown("SIGINT"));
}

void start();
