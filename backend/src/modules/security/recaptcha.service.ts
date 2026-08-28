import { env } from "../../config/env.js";
import { AppError, RecaptchaError } from "../../utils/safe-error.js";
import { createExternalRequestSignal } from "../../utils/external-http.js";

type RecaptchaVerifyResponse = {
  success: boolean;
  challenge_ts?: string;
  hostname?: string;
  // Presente apenas no reCAPTCHA v3 (0.0 = provavel bot, 1.0 = provavel humano).
  score?: number;
  action?: string;
  "error-codes"?: string[];
};

const recaptchaVerifyUrl = "https://www.google.com/recaptcha/api/siteverify";

function allowedHostnames() {
  const configured = env.RECAPTCHA_ALLOWED_HOSTNAMES.map((hostname) => hostname.toLowerCase());
  return new Set(configured.length > 0 ? configured : [new URL(env.FRONTEND_URL).hostname.toLowerCase()]);
}

// Structured verdict returned by verify() for score-based outcomes (Fase 2):
//  - "pass": score >= RECAPTCHA_MIN_SCORE, ou reCAPTCHA desabilitado, ou token v2
//    sem score. Segue o fluxo normalmente.
//  - "intermediate": RECAPTCHA_HARD_BLOCK_SCORE <= score < RECAPTCHA_MIN_SCORE.
//    O caller deve oferecer o fallback por e-mail em vez de bloquear.
//  - "hard_block": score < RECAPTCHA_HARD_BLOCK_SCORE. Bloqueio direto.
// Token ausente/invalido e falha de rede continuam sendo EXCECAO (bloqueio
// imediato, sem fallback), pois nao ha score confiavel para decidir.
export type RecaptchaOutcome = "pass" | "intermediate" | "hard_block";

export type RecaptchaVerdict = {
  outcome: RecaptchaOutcome;
  score: number | null;
  action: string | null;
  errorCodes: string[];
};

const passthroughVerdict: RecaptchaVerdict = {
  outcome: "pass",
  score: null,
  action: null,
  errorCodes: []
};

export class RecaptchaService {
  constructor(
    private readonly fetchImplementation: typeof fetch = fetch,
    private readonly timeoutProvider: () => number = () => env.EXTERNAL_HTTP_TIMEOUT_MS
  ) {}

  isEnabled() {
    return env.RECAPTCHA_ENABLED;
  }

  async verify(token: string | undefined, expectedAction: "login" | "register"): Promise<RecaptchaVerdict> {
    if (!env.RECAPTCHA_ENABLED) {
      return passthroughVerdict;
    }

    if (!env.RECAPTCHA_SECRET_KEY) {
      throw new Error("RECAPTCHA_SECRET_KEY is required when RECAPTCHA_ENABLED=true");
    }

    if (!token) {
      throw new AppError(400, "RECAPTCHA_REQUIRED", "Verificação de segurança obrigatória.");
    }

    const body = new URLSearchParams({
      secret: env.RECAPTCHA_SECRET_KEY,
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
      throw new AppError(503, "RECAPTCHA_SERVICE_UNAVAILABLE", "Erro ao verificar segurança. Tente novamente.");
    }

    // Log the full Google siteverify response so real-world rejections can be
    // diagnosed later (score/action/hostname/challenge_ts/error-codes). The raw
    // token is never logged.
    const score = typeof data.score === "number" ? data.score : null;
    const action = data.action ?? null;
    const errorCodes = data["error-codes"] ?? [];

    console.info("[recaptcha] verify result", {
      success: data.success,
      score,
      action,
      hostname: data.hostname ?? null,
      challenge_ts: data.challenge_ts ?? null,
      errorCodes
    });

    const details = { score, action, errorCodes };

    // Token invalido/expirado (success:false) continua bloqueio imediato: nao ha
    // score confiavel para oferecer fallback.
    if (!data.success) {
      throw new RecaptchaError(
        400,
        "RECAPTCHA_FAILED",
        "Verificação de segurança falhou. Tente novamente.",
        details
      );
    }

    const challengeTimestamp = data.challenge_ts ? Date.parse(data.challenge_ts) : Number.NaN;
    const tokenAgeMs = Date.now() - challengeTimestamp;
    const contextIsValid =
      data.action === expectedAction &&
      typeof data.hostname === "string" &&
      allowedHostnames().has(data.hostname.toLowerCase()) &&
      Number.isFinite(challengeTimestamp) &&
      tokenAgeMs >= -30_000 &&
      tokenAgeMs <= env.RECAPTCHA_TOKEN_TTL_SECONDS * 1_000;

    if (!contextIsValid) {
      throw new RecaptchaError(
        400,
        "RECAPTCHA_FAILED",
        "Verificação de segurança falhou. Tente novamente.",
        details
      );
    }

    // Tokens sem score ainda precisam passar por action, hostname e idade acima.
    if (score === null) {
      return { outcome: "pass", score, action, errorCodes };
    }

    if (score < env.RECAPTCHA_HARD_BLOCK_SCORE) {
      return { outcome: "hard_block", score, action, errorCodes };
    }

    if (score < env.RECAPTCHA_MIN_SCORE) {
      return { outcome: "intermediate", score, action, errorCodes };
    }

    return { outcome: "pass", score, action, errorCodes };
  }
}

export const recaptchaService = new RecaptchaService();
