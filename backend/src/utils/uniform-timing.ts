import { randomInt } from "node:crypto";

export type UniformOutcome<T> =
  | { status: "done"; value: T }
  | { status: "error"; error: unknown }
  | { status: "late" };

// Executa um fluxo cujo resultado nao pode revelar se um e-mail existe (cadastro,
// esqueci a senha, reenvio) e so devolve o resultado no prazo alvo + jitter. Assim o
// custo desigual entre "conta existe" e "nao existe" (Argon2, gravacoes, envio pela
// Resend) nao vira oraculo de tempo. Se o trabalho estourar o prazo, a resposta sai
// como "late" (o chamador responde a mensagem generica) e ele termina em segundo plano.
export async function runWithUniformTiming<T>(
  work: () => Promise<T>,
  options: { targetMs: number; jitterMs: number; onLateFailure: (error: unknown) => void }
): Promise<UniformOutcome<T>> {
  const delayMs = options.targetMs + (options.jitterMs > 0 ? randomInt(0, options.jitterMs + 1) : 0);
  const settled = work().then(
    (value): UniformOutcome<T> => ({ status: "done", value }),
    (error: unknown): UniformOutcome<T> => ({ status: "error", error })
  );
  let timer: NodeJS.Timeout | undefined;
  const deadline = new Promise<"deadline">((resolve) => {
    timer = setTimeout(() => resolve("deadline"), delayMs);
  });

  const first = await Promise.race([settled, deadline]);

  if (first === "deadline") {
    void settled.then((outcome) => {
      if (outcome.status === "error") options.onLateFailure(outcome.error);
    });
    return { status: "late" };
  }

  await deadline;
  clearTimeout(timer);
  return first;
}
