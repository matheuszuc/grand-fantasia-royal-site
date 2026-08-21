import type { ScheduledTask } from "node-cron";

export async function stopScheduledTasks(tasks: ScheduledTask[]) {
  for (const task of tasks) {
    await task.stop();
    await task.destroy();
  }
}
