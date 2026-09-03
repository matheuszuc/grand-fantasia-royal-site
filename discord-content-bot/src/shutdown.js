function wait(ms) { return new Promise((resolve) => setTimeout(resolve, ms)); }

export async function gracefulShutdown({ client, queues, checkpoints, logger, timeoutMs }) {
  let timedOut = false;
  const drain = (async () => {
    await Promise.allSettled([...queues.values()]);
    await Promise.allSettled([checkpoints.flush(), logger.info("Encerramento gracioso concluido."), logger.flush()]);
  })();
  await Promise.race([
    drain,
    wait(timeoutMs).then(() => { timedOut = true; })
  ]);
  client.destroy();
  if (timedOut) {
    void logger.warn("Timeout ao drenar operacoes pendentes no encerramento.", { timeoutMs });
    return { timedOut };
  }
  await logger.flush();
  return { timedOut };
}
