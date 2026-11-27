import type { ScheduledTask } from "node-cron";

export async function stopScheduledTasks(tasks: ScheduledTask[]) {
  const errors: unknown[] = [];
  for (const task of tasks) {
    for (const stop of [() => task.stop(), () => task.destroy()]) {
      try {
        await stop();
      } catch (error) {
        errors.push(error);
      }
    }
  }
  if (errors.length) throw new AggregateError(errors, "One or more scheduled tasks failed to stop");
}
