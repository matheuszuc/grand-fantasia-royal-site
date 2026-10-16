import { env } from "../../../../config/env.js";
import { AppError } from "../../../../utils/safe-error.js";
import { createExternalRequestSignal, isExternalRequestTimeout } from "../../../../utils/external-http.js";

type FetchFn = typeof fetch;

function providerError(error: unknown): never {
  if (isExternalRequestTimeout(error)) {
    throw new AppError(503, "WOOVI_TIMEOUT", "Nao foi possivel gerar o pagamento via Pix no momento. Tente novamente em instantes.");
  }
  throw new AppError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Pagamento Pix indisponivel no momento.");
}

export class WooviHttpClient {
  constructor(
    private readonly config = {
      appId: env.WOOVI_APP_ID ?? "",
      baseUrl: env.WOOVI_BASE_URL,
      timeoutMs: env.EXTERNAL_HTTP_TIMEOUT_MS
    },
    private readonly fetchFn: FetchFn = fetch
  ) {}

  async request<T>(path: string, init: { method?: string; body?: unknown; retrySafe?: boolean; timeoutMs?: number } = {}): Promise<T> {
    const method = init.method ?? "GET";
    const deadline = init.timeoutMs === undefined ? null : Date.now() + Math.max(0, init.timeoutMs);
    const execute = async (): Promise<T> => {
      const remainingMs = deadline === null ? this.config.timeoutMs : Math.min(this.config.timeoutMs, deadline - Date.now());
      if (remainingMs <= 0) {
        throw new AppError(503, "WOOVI_TIMEOUT", "Tempo para consultar a cobranca Pix esgotado.");
      }
      const body = init.body === undefined ? undefined : JSON.stringify(init.body);
      let response: Response;

      try {
        response = await this.fetchFn(new URL(path, `${this.config.baseUrl.replace(/\/+$/, "")}/`), {
          method,
          headers: {
            Authorization: this.config.appId,
            Accept: "application/json",
            ...(body ? { "Content-Type": "application/json" } : {})
          },
          body,
          signal: createExternalRequestSignal(remainingMs)
        });
      } catch (error) {
        return providerError(error);
      }

      let responseBody: unknown = null;
      try {
        responseBody = await response.json();
      } catch {
        // Respostas de erro sem JSON sao normalizadas abaixo sem expor o corpo.
      }
      
      if (response.status === 404) {
        throw new AppError(404, "WOOVI_CHARGE_NOT_FOUND", "Cobranca Pix nao encontrada.");
      }
      if (response.status === 429) {
        throw new AppError(503, "WOOVI_RATE_LIMITED", "Pagamento Pix temporariamente indisponivel.");
      }
      // 4xx na criacao: a Woovi recusou o pedido, nenhuma cobranca foi criada (definitivo).
      // 5xx continua ambiguo: o servidor pode ter criado a cobranca antes de falhar.
      if (method === "POST" && response.status >= 400 && response.status < 500) {
        throw new AppError(503, "WOOVI_CHARGE_REJECTED", "Pagamento Pix indisponivel no momento.");
      }
      if (!response.ok) {
        throw new AppError(
          503,
          method === "POST" ? "WOOVI_CHARGE_CREATION_FAILED" : "PAYMENT_PROVIDER_UNAVAILABLE",
          "Pagamento Pix indisponivel no momento."
        );
      }

      return responseBody as T;
    };

    try {
      return await execute();
    } catch (error) {
      const retryable = error instanceof AppError && ["WOOVI_TIMEOUT", "WOOVI_RATE_LIMITED", "PAYMENT_PROVIDER_UNAVAILABLE"].includes(error.code);
      if (!init.retrySafe || !retryable) throw error;
      if (deadline !== null && deadline - Date.now() <= 150) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150));
      return execute();
    }
  }
}
