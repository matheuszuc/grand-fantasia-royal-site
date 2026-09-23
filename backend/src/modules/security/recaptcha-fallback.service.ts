import { randomInt, timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { emailService } from "../email/email.service.js";
import { decryptSensitiveJson, encryptSensitiveJson } from "./pending-game-account-crypto.js";
import { securityEventsService } from "./security-events.service.js";
import { tokenService } from "./token.service.js";

type RequestInfo = {
  ip?: string;
  userAgent?: string;
};

// Data needed to finalize the original action after the code is validated. The
// The register payload carries an Argon2id verifier, never a plaintext password.
// Registration is finalized only after the client submits the password again.
export type RecaptchaFallbackPayload =
  | { purpose: "login"; userId: string; rememberMe?: boolean; credentialFingerprint?: string }
  | {
      purpose: "register";
      gameLogin: string;
      emailNormalized: string;
      passwordHash: string;
      termsAcceptedAt: string;
      invitationCodeId?: string;
      inviterUserId?: string;
    };

export type RecaptchaFallbackPurpose = RecaptchaFallbackPayload["purpose"];

type CreateChallengeInput = {
  email: string;
  score: number | null;
  payload: RecaptchaFallbackPayload;
  requestInfo: RequestInfo;
};

export type CreatedChallenge = {
  // Opaque token handed to the client. The DB stores only its SHA-256 hash, so a
  // leaked row cannot be redeemed.
  challengeToken: string;
  purpose: RecaptchaFallbackPurpose;
  expiresAt: Date;
  maskedEmail: string;
};

// Generic, non-revealing error for anything wrong with a challenge (missing,
// expired, wrong code, too many attempts). Avoids leaking which one it was.
const invalidChallengeError = new AppError(
  400,
  "INVALID_OR_EXPIRED_TOKEN",
  "Código inválido ou expirado. Recomece a verificação."
);

const rateLimitedError = new AppError(
  429,
  "RATE_LIMITED",
  "Muitas solicitações de verificação. Tente novamente mais tarde."
);

function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

function generateVerificationCode() {
  // 6 dígitos, com zeros à esquerda preservados.
  return String(randomInt(0, 1_000_000)).padStart(6, "0");
}

// Timing-safe comparison of two SHA-256 hex digests of identical length.
function safeHashEquals(a: string, b: string) {
  const bufferA = Buffer.from(a, "hex");
  const bufferB = Buffer.from(b, "hex");

  return bufferA.length === bufferB.length && timingSafeEqual(bufferA, bufferB);
}

// Mask the local part so the client can show "para onde enviamos" without
// exposing the full address: "matheus" -> "ma***", short locals -> "*".
function maskEmail(email: string) {
  const [localPart, domain] = email.split("@");

  if (!localPart || !domain) {
    return "***";
  }

  const visible = localPart.length <= 2 ? localPart.slice(0, 1) : localPart.slice(0, 2);
  return `${visible}***@${domain}`;
}

// Le o payload aceitando os dois formatos: o envelope cifrado { enc } atual e o
// JSON em claro dos desafios criados antes desta mudanca. Desafios expiram em
// minutos, entao o ramo legado deixa de ser exercitado logo apos o deploy.
export function readChallengePayload(payload: unknown): RecaptchaFallbackPayload {
  if (payload && typeof payload === "object" && "enc" in payload) {
    const envelope = (payload as { enc?: unknown }).enc;
    if (typeof envelope === "string") {
      return decryptSensitiveJson<RecaptchaFallbackPayload>(envelope);
    }
  }
  return payload as RecaptchaFallbackPayload;
}

export class RecaptchaFallbackService {
  // Rate limit counted in the database (survives restarts / multiple instances):
  // at most RECAPTCHA_FALLBACK_MAX_PER_HOUR challenges per e-mail in the last hour.
  private async isRateLimited(email: string) {
    const since = new Date(Date.now() - 60 * 60 * 1000);
    const recentCount = await prisma.recaptchaFallbackChallenge.count({
      where: {
        email,
        createdAt: { gte: since }
      }
    });

    return recentCount >= env.RECAPTCHA_FALLBACK_MAX_PER_HOUR;
  }

  async createChallenge(input: CreateChallengeInput): Promise<CreatedChallenge> {
    const email = input.email;

    if (await this.isRateLimited(email)) {
      await securityEventsService.record({
        eventType: "RECAPTCHA_FALLBACK_RATE_LIMITED",
        ip: input.requestInfo.ip,
        userAgent: input.requestInfo.userAgent,
        metadata: { purpose: input.payload.purpose }
      });
      throw rateLimitedError;
    }

    const challengeToken = tokenService.generateSecureToken();
    const code = generateVerificationCode();
    const expiresAt = addMinutes(new Date(), env.RECAPTCHA_FALLBACK_TTL_MINUTES);

    await prisma.recaptchaFallbackChallenge.create({
      data: {
        challengeTokenHash: tokenService.hashToken(challengeToken),
        codeHash: tokenService.hashShortCode(code),
        purpose: input.payload.purpose,
        email,
        // Cifrado em repouso com o mesmo envelope AES-256-GCM de
        // PendingGameAccount.encryptedPasswordHash. O payload carrega o
        // verificador Argon2id e o e-mail normalizado; a linha e efemera e o cron
        // de retencao ja a remove, mas nao ha razao para mante-la em claro.
        payload: { enc: encryptSensitiveJson(input.payload) } satisfies Prisma.InputJsonValue,
        score: input.score,
        status: "pending",
        expiresAt,
        attempts: 0,
        ipHash: tokenService.hashOptionalValue(input.requestInfo.ip),
        userAgentHash: tokenService.hashOptionalValue(input.requestInfo.userAgent)
      }
    });

    // Send the code after persisting so a delivery failure does not leave the
    // user without a redeemable challenge. Email errors surface as 503.
    await emailService.sendRecaptchaFallbackEmail({
      email,
      verificationCode: code,
      expiresInMinutes: env.RECAPTCHA_FALLBACK_TTL_MINUTES
    });

    await securityEventsService.record({
      eventType: "RECAPTCHA_FALLBACK_ISSUED",
      ip: input.requestInfo.ip,
      userAgent: input.requestInfo.userAgent,
      metadata: { purpose: input.payload.purpose, score: input.score }
    });

    return {
      challengeToken,
      purpose: input.payload.purpose,
      expiresAt,
      maskedEmail: maskEmail(email)
    };
  }

  // Validates the code and, on success, atomically consumes the challenge and
  // returns its payload so the caller can finalize the original action. Wrong
  // codes increment attempts; exceeding RECAPTCHA_FALLBACK_MAX_ATTEMPTS or an
  // expired challenge invalidates it (status "consumed"), forcing a restart.
  async verifyChallenge(
    challengeToken: string | undefined,
    code: string | undefined,
    expectedPurpose: RecaptchaFallbackPurpose,
    requestInfo: RequestInfo = {}
  ): Promise<RecaptchaFallbackPayload> {
    if (!challengeToken || !code) {
      throw invalidChallengeError;
    }

    const challengeTokenHash = tokenService.hashToken(challengeToken);
    const challenge = await prisma.recaptchaFallbackChallenge.findUnique({
      where: { challengeTokenHash }
    });

    const now = new Date();

    if (
      !challenge ||
      challenge.status !== "pending" ||
      challenge.purpose !== expectedPurpose ||
      challenge.expiresAt <= now
    ) {
      await this.recordFailure(expectedPurpose, "missing_expired_or_consumed", requestInfo);
      throw invalidChallengeError;
    }

    const codeMatches = safeHashEquals(challenge.codeHash, tokenService.hashShortCode(code));

    if (!codeMatches) {
      // Incremento e decisao de exaustao acontecem no mesmo UPDATE. Duas requisicoes
      // paralelas nunca conseguem gravar o mesmo contador lido anteriormente.
      const incremented = await prisma.$queryRaw<Array<{ attempts: number; status: string }>>`
        UPDATE "recaptcha_fallback_challenges"
           SET "attempts" = "attempts" + 1,
               "status" = CASE
                 WHEN "attempts" + 1 >= ${env.RECAPTCHA_FALLBACK_MAX_ATTEMPTS}
                 THEN 'consumed'
                 ELSE 'pending'
               END
         WHERE "id" = ${challenge.id}::uuid
           AND "status" = 'pending'
           AND "expires_at" > ${now}
           AND "attempts" < ${env.RECAPTCHA_FALLBACK_MAX_ATTEMPTS}
        RETURNING "attempts", "status"
      `;
      const exhausted = incremented.length === 0 || incremented[0]!.status === "consumed";

      await this.recordFailure(
        expectedPurpose,
        exhausted ? "max_attempts_exceeded" : "wrong_code",
        requestInfo
      );
      throw invalidChallengeError;
    }

    // Consume atomically: only the transition from "pending" wins, preventing a
    // concurrent double-redeem of the same code.
    const consumed = await prisma.recaptchaFallbackChallenge.updateMany({
      where: { id: challenge.id, status: "pending", expiresAt: { gt: now } },
      data: { status: "consumed" }
    });

    if (consumed.count === 0) {
      await this.recordFailure(expectedPurpose, "consume_race", requestInfo);
      throw invalidChallengeError;
    }

    await securityEventsService.record({
      eventType: "RECAPTCHA_FALLBACK_VERIFIED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: { purpose: expectedPurpose }
    });

    return readChallengePayload(challenge.payload);
  }

  private async recordFailure(
    purpose: RecaptchaFallbackPurpose,
    reason: string,
    requestInfo: RequestInfo
  ) {
    await securityEventsService.record({
      eventType: "RECAPTCHA_FALLBACK_FAILED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: { purpose, reason }
    });
  }
}

export const recaptchaFallbackService = new RecaptchaFallbackService();
