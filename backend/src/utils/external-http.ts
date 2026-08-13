export function createExternalRequestSignal(timeoutMs: number) {
  return AbortSignal.timeout(timeoutMs);
}

export function isExternalRequestTimeout(error: unknown) {
  return (
    error instanceof Error &&
    (error.name === "AbortError" || error.name === "TimeoutError")
  );
}
