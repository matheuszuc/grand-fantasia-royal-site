import cron from "node-cron";

import { env } from "../../config/env.js";
import { trackScheduledOperation } from "../../utils/server-shutdown.js";
import { invitationsService } from "./invitations.service.js";

export async function runInvitationActivityJob(now = new Date()) {
  try {
    const summary = await invitationsService.runDailySnapshots(now);
    if (summary.validated > 0 || summary.errors > 0) {
      console.log("invitation activity cron finished", summary);
    }
  } catch (error) {
    console.error("invitation activity cron failed", error);
  }
}

export function registerInvitationActivityCron() {
  const expression = (env.INVITATION_ACTIVITY_CRON_EXPRESSION ?? "").trim();
  if (!expression) return;
  if (!cron.validate(expression)) {
    console.warn("invitation activity cron: invalid expression, cron not registered");
    return;
  }
  return cron.schedule(expression, () => void trackScheduledOperation(() => runInvitationActivityJob(), "invitation_activity"), { timezone: "America/Sao_Paulo" });
}
