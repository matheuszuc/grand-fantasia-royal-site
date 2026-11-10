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
import { prisma } from "./database/prisma.js";
import { gfDatabaseService } from "./modules/game-delivery/gf-database.service.js";
import { gameAccountService } from "./modules/game-account/game-account.service.js";
import { beginScheduledOperationShutdown, getScheduledOperationSnapshot, runShutdownSequence, SHUTDOWN_TIMEOUT_MS, waitForScheduledOperations } from "./utils/server-shutdown.js";
import { createProcessShutdown } from "./utils/process-shutdown.js";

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

  const runShutdown = async (signal: string) => {
    beginScheduledOperationShutdown();
    app.log.info({ signal }, "Shutting down server");
    await runShutdownSequence([
      { name: "scheduled_tasks", run: () => stopScheduledTasks(scheduledTasks) },
      { name: "scheduled_operations", run: () => waitForScheduledOperations() },
      { name: "fastify", run: () => app.close() },
      { name: "game_database_pools", run: () => gfDatabaseService.close() },
      { name: "game_account_pools", run: () => gameAccountService.close() },
      { name: "prisma", run: () => prisma.$disconnect() }
    ], (stage, event) => {
      const context = { signal, stage, durationMs: event.durationMs, error: event.error };
      if (event.status === "started") app.log.info(context, "Shutdown step started");
      else if (event.status === "completed") app.log.info(context, "Shutdown step completed");
      else if (event.status === "failed") app.log.error(context, "Shutdown step failed");
      else if (event.status === "timed_out") {
        app.log.error({ ...context, activeScheduledOperations: getScheduledOperationSnapshot() }, "Shutdown step timed out");
      } else app.log.error(context, "Shutdown step skipped after global timeout");
    }, SHUTDOWN_TIMEOUT_MS);
  };
  const shutdown = createProcessShutdown(runShutdown, SHUTDOWN_TIMEOUT_MS + 5_000, {
    exit: (code) => process.exit(code),
    setTimer: (fn, ms) => setTimeout(fn, ms),
    onWatchdog: () => app.log.error({ activeScheduledOperations: getScheduledOperationSnapshot() }, "Shutdown watchdog forcing exit"),
    onError: (signal, error) => app.log.error({ signal, error }, "Shutdown completed with errors")
  });

  process.once("SIGTERM", () => { void shutdown("SIGTERM"); });
  process.once("SIGINT", () => { void shutdown("SIGINT"); });
}

void start();
