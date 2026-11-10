export type ShutdownStep = { name: string; run: () => Promise<unknown> | unknown };
export type CloseablePool = { end: () => Promise<unknown> };
const scheduledOperations = new Set<Promise<unknown>>();

export function trackScheduledOperation<T>(run: () => Promise<T> | T) {
  const operation = Promise.resolve().then(run);
  scheduledOperations.add(operation);
  // Keep the rejection observable to waitForScheduledOperations without allowing
  // an unhandled rejection when a scheduler callback intentionally discards it.
  void operation.then(
    () => { scheduledOperations.delete(operation); },
    () => { scheduledOperations.delete(operation); }
  );
  void operation.catch(() => undefined);
  return operation;
}

export async function waitForScheduledOperations() {
  const errors: unknown[] = [];
  while (scheduledOperations.size > 0) {
    const results = await Promise.allSettled([...scheduledOperations]);
    errors.push(...results.flatMap((result) => result.status === "rejected" ? [result.reason] : []));
  }
  if (errors.length) throw new AggregateError(errors, "One or more scheduled operations failed");
}

export async function closePools(pools: CloseablePool[]) {
  const results = await Promise.allSettled(pools.map((pool) => pool.end()));
  const errors = results.flatMap((result) => result.status === "rejected" ? [result.reason] : []);
  if (errors.length) throw new AggregateError(errors, "Failed to close one or more PostgreSQL pools");
}

export async function runShutdownSequence(
  steps: ShutdownStep[],
  onStep: (name: string, durationMs: number, error?: unknown) => void
) {
  const errors: unknown[] = [];
  for (const step of steps) {
    const startedAt = Date.now();
    let error: unknown;
    try {
      await step.run();
    } catch (caught) {
      error = caught;
      errors.push(caught);
    } finally {
      onStep(step.name, Date.now() - startedAt, error);
    }
  }
  if (errors.length) throw new AggregateError(errors, "One or more backend shutdown steps failed");
}

export function createShutdownHandler(
  run: (signal: string) => Promise<void>,
  onError: (signal: string, error: unknown) => void
) {
  let shutdown: Promise<void> | undefined;
  return (signal: string) => {
    shutdown ??= run(signal).catch((error) => onError(signal, error));
    return shutdown;
  };
}
