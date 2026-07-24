import { readFileSync } from "node:fs";
import { request as httpsRequest } from "node:https";
import { URL, URLSearchParams } from "node:url";

import { env } from "../../../../config/env.js";
import { AppError } from "../../../../utils/safe-error.js";

type TokenResponse = { access_token?: string; expires_in?: number; token_type?: string };
type RequestResult = { status: number; body: unknown; headers: Record<string, string | string[] | undefined> };
type RequestFn = (url: URL, options: { method: string; headers: Record<string, string>; body?: string; timeoutMs: number; cert: Buffer; key: Buffer }) => Promise<RequestResult>;

function defaultRequest(url: URL, options: Parameters<RequestFn>[1]): Promise<RequestResult> {
  return new Promise((resolve, reject) => {
    const request = httpsRequest(url, {
      method: options.method,
      headers: options.headers,
      cert: options.cert,
      key: options.key,
      minVersion: "TLSv1.2",
      timeout: options.timeoutMs
    }, (response) => {
      const chunks: Buffer[] = [];
      response.on("data", (chunk) => chunks.push(Buffer.from(chunk)));
      response.on("end", () => {
        const text = Buffer.concat(chunks).toString("utf8");
        let body: unknown = null;
        if (text) {
          try { body = JSON.parse(text); } catch { body = { message: text.slice(0, 300) }; }
        }
        resolve({ status: response.statusCode ?? 500, body, headers: response.headers });
      });
    });
    request.once("timeout", () => request.destroy(Object.assign(new Error("timeout"), { code: "INTER_TIMEOUT" })));
    request.once("error", reject);
    if (options.body) request.write(options.body);
    request.end();
  });
}

function normalizeInterError(error: unknown): never {
  const code = error instanceof Error && "code" in error ? String(error.code) : "";
  if (code === "INTER_TIMEOUT") {
    throw new AppError(503, "INTER_TIMEOUT", "Não foi possível gerar o pagamento via Pix no momento. Tente novamente em instantes.");
  }
  if (/CERT|TLS|PEM|KEY/i.test(code) || (error instanceof Error && /certificate|PEM|private key/i.test(error.message))) {
    throw new AppError(503, "INTER_CERTIFICATE_ERROR", "Pagamento Pix indisponível no momento.");
  }
  throw new AppError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Pagamento Pix indisponível no momento.");
}

export class InterHttpClient {
  private token: { value: string; refreshAt: number } | null = null;
  private tokenPromise: Promise<string> | null = null;
  private readonly cert: Buffer;
  private readonly key: Buffer;

  constructor(
    private readonly config = {
      clientId: env.INTER_CLIENT_ID ?? "",
      clientSecret: env.INTER_CLIENT_SECRET ?? "",
      certPath: env.INTER_CERT_PATH ?? "",
      keyPath: env.INTER_KEY_PATH ?? "",
      tokenUrl: env.INTER_TOKEN_URL,
      timeoutMs: env.INTER_REQUEST_TIMEOUT_MS,
      scopes: env.INTER_SCOPES
    },
    private readonly requestFn: RequestFn = defaultRequest
  ) {
    try {
      this.cert = config.certPath ? readFileSync(config.certPath) : Buffer.alloc(0);
      this.key = config.keyPath ? readFileSync(config.keyPath) : Buffer.alloc(0);
    } catch {
      throw new AppError(503, "INTER_CERTIFICATE_ERROR", "Certificado do provedor de pagamento indisponível.");
    }
  }

  private async getToken() {
    if (this.token && Date.now() < this.token.refreshAt) return this.token.value;
    if (this.tokenPromise) return this.tokenPromise;
    this.tokenPromise = this.requestToken().finally(() => { this.tokenPromise = null; });
    return this.tokenPromise;
  }

  private async requestToken() {
    const body = new URLSearchParams({
      client_id: this.config.clientId,
      client_secret: this.config.clientSecret,
      grant_type: "client_credentials",
      scope: this.config.scopes
    }).toString();
    let result: RequestResult;
    try {
      result = await this.requestFn(new URL(this.config.tokenUrl), {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded", "Content-Length": String(Buffer.byteLength(body)) },
        body,
        timeoutMs: this.config.timeoutMs,
        cert: this.cert,
        key: this.key
      });
    } catch (error) { return normalizeInterError(error); }
    if (result.status < 200 || result.status >= 300) {
      throw new AppError(503, "INTER_AUTH_FAILED", "Pagamento Pix indisponível no momento.");
    }
    const token = result.body as TokenResponse;
    if (!token.access_token) throw new AppError(503, "INTER_AUTH_FAILED", "Pagamento Pix indisponível no momento.");
    const ttlMs = Math.max(60, token.expires_in ?? 3600) * 1000;
    this.token = { value: token.access_token, refreshAt: Date.now() + Math.max(30_000, ttlMs - 120_000) };
    return token.access_token;
  }

  async request<T>(pathOrUrl: string, init: { method?: string; body?: unknown; retrySafe?: boolean } = {}): Promise<T> {
    const method = init.method ?? "GET";
    const execute = async (allowAuthRefresh: boolean): Promise<T> => {
      const token = await this.getToken();
      const body = init.body === undefined ? undefined : JSON.stringify(init.body);
      let result: RequestResult;
      try {
        result = await this.requestFn(new URL(pathOrUrl), {
          method,
          headers: {
            Authorization: `Bearer ${token}`,
            Accept: "application/json",
            ...(body ? { "Content-Type": "application/json", "Content-Length": String(Buffer.byteLength(body)) } : {})
          },
          body,
          timeoutMs: this.config.timeoutMs,
          cert: this.cert,
          key: this.key
        });
      } catch (error) { return normalizeInterError(error); }
      if (result.status === 401 && allowAuthRefresh && init.retrySafe) {
        this.token = null;
        return execute(false);
      }
      if (result.status === 404) throw new AppError(404, "INTER_CHARGE_NOT_FOUND", "Cobrança Pix não encontrada.");
      if (result.status === 429) throw new AppError(503, "INTER_RATE_LIMITED", "Pagamento Pix temporariamente indisponível.");
      if (result.status < 200 || result.status >= 300) {
        throw new AppError(503, method === "PUT" ? "INTER_CHARGE_CREATION_FAILED" : "PAYMENT_PROVIDER_UNAVAILABLE", "Pagamento Pix indisponível no momento.");
      }
      return result.body as T;
    };
    try {
      return await execute(true);
    } catch (error) {
      const retryable = error instanceof AppError && ["INTER_TIMEOUT", "INTER_RATE_LIMITED", "PAYMENT_PROVIDER_UNAVAILABLE"].includes(error.code);
      if (!init.retrySafe || !retryable) throw error;
      await new Promise((resolve) => setTimeout(resolve, 150));
      return execute(true);
    }
  }
}
