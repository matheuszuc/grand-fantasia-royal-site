import cron from "node-cron";

import { env } from "../../config/env.js";
import { trackScheduledOperation } from "../../utils/server-shutdown.js";
import { runDataRetention } from "./data-retention.service.js";

export async function runDataRetentionJob(now = new Date()) {
  try {
    const summary = await runDataRetention(now);
    console.info("data retention cron finished", summary);
  } catch (error) {
    console.error("data retention cron failed", error);
  }
}

export function registerDataRetentionCron() {
  const expression = env.DATA_RETENTION_CRON_EXPRESSION.trim();
  if (!expression || !cron.validate(expression)) {
    console.warn("data retention cron: invalid or empty expression, cron not registered");
    return;
  }
  return cron.schedule(expression, () => void trackScheduledOperation(() => runDataRetentionJob(), "data_retention"), {
    timezone: "America/Sao_Paulo"
  });
}
