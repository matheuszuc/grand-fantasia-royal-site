export type ShutdownStep = { name: string; run: () => Promise<unknown> | unknown };
export type CloseablePool = { end: () => Promise<unknown> };
export type ShutdownStepEvent = {
  status: "started" | "completed" | "failed" | "timed_out" | "skipped";
  durationMs: number;
  error?: unknown;
};
export type ScheduledOperationSnapshot = { name: string; durationMs: number };

// systemd allows 90s. Leave 15s for log flushing and its final SIGKILL fallback.
export const SHUTDOWN_TIMEOUT_MS = 75_000;

const scheduledOperations = new Map<Promise<unknown>, { name: string; startedAt: number }>();
let acceptingScheduledOperations = true;

export function trackScheduledOperation<T>(run: () => Promise<T> | T, name = "scheduled_operation") {
  if (!acceptingScheduledOperations) return null;

  let resolveOperation!: (value: T | PromiseLike<T>) => void;
  let rejectOperation!: (reason?: unknown) => void;
  const operation = new Promise<T>((resolve, reject) => {
    resolveOperation = resolve;
    rejectOperation = reject;
  });
  scheduledOperations.set(operation, { name, startedAt: performance.now() });

  // Invoke synchronously after tracking so shutdown cannot race a queued callback
  // and close its database handles before the operation has even started.
  try {
    Promise.resolve(run()).then(resolveOperation, rejectOperation);
  } catch (error) {
    rejectOperation(error);
  }

  void operation.then(
    () => { scheduledOperations.delete(operation); },
    () => { scheduledOperations.delete(operation); }
  );
  // Cron callbacks intentionally discard this promise; the shutdown drain still
  // observes failures without creating an unhandled rejection.
  void operation.catch(() => undefined);
  return operation;
}

export function beginScheduledOperationShutdown() {
  acceptingScheduledOperations = false;
}

// Long-running jobs check this between idempotent units of work so shutdown does not
// have to wait for a full pass (e.g. mission_state scans every character x mission).
export function isScheduledOperationShutdownRequested() {
  return !acceptingScheduledOperations;
}

export function getScheduledOperationSnapshot(): ScheduledOperationSnapshot[] {
  const now = performance.now();
  return [...scheduledOperations.values()].map(({ name, startedAt }) => ({ name, durationMs: now - startedAt }));
}

export async function waitForScheduledOperations() {
  const errors: unknown[] = [];
  while (scheduledOperations.size > 0) {
    const results = await Promise.allSettled([...scheduledOperations.keys()]);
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
  onStep: (name: string, event: ShutdownStepEvent) => void,
  timeoutMs = SHUTDOWN_TIMEOUT_MS
) {
  const deadline = performance.now() + timeoutMs;
  const errors: unknown[] = [];
  let timedOut = false;

  for (let index = 0; index < steps.length; index += 1) {
    const step = steps[index]!;
    const remainingMs = deadline - performance.now();
    if (remainingMs <= 0) {
      timedOut = true;
      const error = new Error("Global shutdown deadline exceeded");
      for (const skipped of steps.slice(index)) {
        onStep(skipped.name, { status: "skipped", durationMs: 0, error });
      }
      break;
    }

    const startedAt = performance.now();
    onStep(step.name, { status: "started", durationMs: 0 });
    let timeoutHandle: ReturnType<typeof setTimeout> | undefined;
    const deadlineReached = new Promise<"timeout">((resolve) => {
      timeoutHandle = setTimeout(() => resolve("timeout"), remainingMs);
    });
    const running = Promise.resolve().then(step.run);

    try {
      const result = await Promise.race([running.then(() => "complete" as const), deadlineReached]);
      if (result === "timeout") {
        timedOut = true;
        // Do not start later pool/Prisma cleanup: the active operation may still be
        // committing a financial or reward change. Its in-flight name and age are
        // logged by the caller; idempotency and reconciliation handle restart recovery.
        const error = new Error(`Global shutdown deadline exceeded during ${step.name}`);
        errors.push(error);
        onStep(step.name, { status: "timed_out", durationMs: performance.now() - startedAt, error });
        for (const skipped of steps.slice(index + 1)) {
          onStep(skipped.name, { status: "skipped", durationMs: 0, error });
        }
        break;
      }
      onStep(step.name, { status: "completed", durationMs: performance.now() - startedAt });
    } catch (error) {
      errors.push(error);
      onStep(step.name, { status: "failed", durationMs: performance.now() - startedAt, error });
    } finally {
      if (timeoutHandle) clearTimeout(timeoutHandle);
    }
  }

  if (timedOut) {
    throw new AggregateError(errors, "Backend shutdown exceeded its global deadline");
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

