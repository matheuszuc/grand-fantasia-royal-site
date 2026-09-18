import { env } from "../../config/env.js";
import { RecaptchaError } from "../../utils/safe-error.js";
import { createExternalRequestSignal } from "../../utils/external-http.js";

type RecaptchaVerifyResponse = {
  success: boolean;
  challenge_ts?: string;
  hostname?: string;
  "error-codes"?: string[];
};

const recaptchaVerifyUrl = "https://www.google.com/recaptcha/api/siteverify";

function allowedHostnames() {
  const configured = env.RECAPTCHA_ALLOWED_HOSTNAMES.map((hostname) => hostname.toLowerCase());
  return new Set(configured.length > 0 ? configured : [new URL(env.FRONTEND_URL).hostname.toLowerCase()]);
}

// reCAPTCHA v2 checkbox: siteverify only returns success/hostname/challenge_ts,
// no score/action. verify() either resolves (token accepted) or throws
// RecaptchaError — there is no intermediate outcome to fall back on.
export type RecaptchaAction = "login" | "register" | "forgot_password";

export class RecaptchaService {
  constructor(
    private readonly fetchImplementation: typeof fetch = fetch,
    private readonly timeoutProvider: () => number = () => env.EXTERNAL_HTTP_TIMEOUT_MS
  ) {}

  isEnabled() {
    return env.RECAPTCHA_ENABLED;
  }

  async verify(token: string | undefined, action: RecaptchaAction): Promise<void> {
    if (!env.RECAPTCHA_ENABLED) {
      return;
    }

    if (!env.RECAPTCHA_V2_SECRET_KEY) {
      throw new Error("RECAPTCHA_V2_SECRET_KEY is required when RECAPTCHA_ENABLED=true");
    }

    if (!token) {
      throw new RecaptchaError(400, "RECAPTCHA_REQUIRED", "Verificação de segurança obrigatória.", {
        reasonCode: "TOKEN_MISSING",
        action,
        errorCodes: []
      });
    }

    const body = new URLSearchParams({
      secret: env.RECAPTCHA_V2_SECRET_KEY,
      response: token
    });

    let data: RecaptchaVerifyResponse;

    try {
      const response = await this.fetchImplementation(recaptchaVerifyUrl, {
        method: "POST",
        headers: { "Content-Type": "application/x-www-form-urlencoded" },
        body: body.toString(),
        signal: createExternalRequestSignal(this.timeoutProvider())
      });
      data = (await response.json()) as RecaptchaVerifyResponse;
    } catch {
      throw new RecaptchaError(503, "RECAPTCHA_SERVICE_UNAVAILABLE", "Erro ao verificar segurança. Tente novamente.", {
        reasonCode: "SERVICE_UNAVAILABLE",
        action,
        errorCodes: []
      });
    }

    const errorCodes = data["error-codes"] ?? [];

    // O token nunca e logado. success/hostname/challenge_ts bastam para
    // diagnosticar rejeicoes reais sem expor dados sensiveis do usuario.
    console.info("[recaptcha] verify result", {
      success: data.success,
      hostname: data.hostname ?? null,
      challenge_ts: data.challenge_ts ?? null,
      errorCodes
    });

    if (!data.success) {
      throw new RecaptchaError(
        400,
        "RECAPTCHA_FAILED",
        "Verificação de segurança falhou. Tente novamente.",
        { reasonCode: "SITEVERIFY_REJECTED", action, errorCodes }
      );
    }

    const hostnameValid = typeof data.hostname === "string" && allowedHostnames().has(data.hostname.toLowerCase());

    if (!hostnameValid) {
      throw new RecaptchaError(
        400,
        "RECAPTCHA_FAILED",
        "Verificação de segurança falhou. Tente novamente.",
        { reasonCode: "HOSTNAME_INVALID", action, errorCodes, hostnameValid: false }
      );
    }
  }
}

export const recaptchaService = new RecaptchaService();
