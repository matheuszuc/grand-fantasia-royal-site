export type ProcessShutdownDeps = {
  exit: (code: number) => void;
  setTimer: (fn: () => void, ms: number) => { unref?: () => void };
  onWatchdog: () => void;
  onError: (signal: string, error: unknown) => void;
};

// A custom SIGTERM/SIGINT listener disables Node's default exit, so the handler must
// call exit itself. When a step times out, later cleanup (fastify, pools, Prisma) is
// skipped on purpose and their open handles would otherwise keep the process alive
// until systemd's SIGKILL. The watchdog covers a sequence that never settles at all.
export function createProcessShutdown(
  run: (signal: string) => Promise<void>,
  watchdogMs: number,
  deps: ProcessShutdownDeps
) {
  let shutdown: Promise<void> | undefined;
  return (signal: string) => {
    shutdown ??= (async () => {
      deps.setTimer(() => { deps.onWatchdog(); deps.exit(1); }, watchdogMs).unref?.();
      try {
        await run(signal);
        deps.exit(0);
      } catch (error) {
        deps.onError(signal, error);
        deps.exit(1);
      }
    })();
    return shutdown;
  };
}
