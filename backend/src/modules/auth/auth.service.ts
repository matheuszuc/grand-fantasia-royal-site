import { randomInt } from "node:crypto";

import type { User } from "@prisma/client";

import { env, isProduction } from "../../config/env.js";
import { getSessionCookieOptions } from "../../config/cookies.js";
import { prisma } from "../../database/prisma.js";
import { normalizeEmail } from "../../utils/normalize-email.js";
import { DISPOSABLE_EMAIL_DOMAINS } from "../../config/disposable-email-domains.js";
import { gfLegacyAuthService } from "../account-migration/gf-legacy-auth.service.js";
import { emailService } from "../email/email.service.js";
import { sessionsService } from "../sessions/sessions.service.js";
import { csrfService } from "../security/csrf.service.js";
import { passwordService } from "../security/password.service.js";
import { recaptchaService } from "../security/recaptcha.service.js";
import {
  recaptchaFallbackService,
  type CreatedChallenge,
  type RecaptchaFallbackPurpose
} from "../security/recaptcha-fallback.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { tokenService } from "../security/token.service.js";
import { usersService } from "../users/users.service.js";
import { usersRepository } from "../users/users.repository.js";
import { AppError, RecaptchaError } from "../../utils/safe-error.js";
import {
  authCookieSchema,
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailCodeSchema,
  verifyEmailQuerySchema,
  type AuthenticatedUser,
  type EmailOnlyInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type VerifyEmailCodeInput,
  type VerifyEmailQuery
} from "./auth.schemas.js";

type RequestInfo = {
  ip?: string;
  userAgent?: string;
};

type LoginResult = {
  user: AuthenticatedUser;
  sessionToken: string;
  cookieOptions: ReturnType<typeof getSessionCookieOptions>;
};

// Returned instead of completing login/register when reCAPTCHA lands in the
// intermediate band: the client must submit the e-mailed code to finalize.
export type RecaptchaChallengeResult = {
  challenge: {
    challengeToken: string;
    purpose: RecaptchaFallbackPurpose;
    expiresAt: string;
    maskedEmail: string;
  };
};

function toChallengeResult(challenge: CreatedChallenge): RecaptchaChallengeResult {
  return {
    challenge: {
      challengeToken: challenge.challengeToken,
      purpose: challenge.purpose,
      expiresAt: challenge.expiresAt.toISOString(),
      maskedEmail: challenge.maskedEmail
    }
  };
}

export function isChallengeResult(
  value: unknown
): value is RecaptchaChallengeResult {
  return Boolean(value) && typeof value === "object" && "challenge" in (value as object);
}

type SuccessResponse = {
  success: true;
  message: string;
};

const invalidCredentialsError = new AppError(
  401,
  "INVALID_CREDENTIALS",
  "E-mail ou senha inválidos."
);

const invalidOrExpiredTokenError = new AppError(
  400,
  "INVALID_OR_EXPIRED_TOKEN",
  "Token inválido ou expirado."
);

const invalidVerificationCodeError = new AppError(
  400,
  "INVALID_OR_EXPIRED_TOKEN",
  "Código inválido ou expirado."
);

const emailNotVerifiedError = new AppError(
  403,
  "EMAIL_NOT_VERIFIED",
  "Confirme seu e-mail antes de acessar sua conta."
);

const emailVerificationGenericResponse: SuccessResponse = {
  success: true,
  message: "Se este e-mail estiver cadastrado e pendente de confirmação, enviaremos uma nova mensagem."
};

const forgotPasswordGenericResponse: SuccessResponse = {
  success: true,
  message: "Se este e-mail existir, enviaremos instruções para redefinir sua senha."
};

function getSafeUser(user: User): AuthenticatedUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    emailVerified: Boolean(user.emailVerifiedAt)
  };
}

function isBlockedUserStatus(status: string) {
  return status === "suspended" || status === "deleted";
}

function isAccountLocked(user: User) {
  return Boolean(user.lockedUntil && user.lockedUntil > new Date());
}

function getNextLockedUntil(failedLoginCount: number) {
  if (failedLoginCount < env.LOGIN_ACCOUNT_LOCK_MAX_FAILURES) {
    return null;
  }

  return new Date(Date.now() + env.LOGIN_ACCOUNT_LOCK_MINUTES * 60 * 1000);
}

function buildFrontendLink(path: string, token: string) {
  const url = new URL(path, env.APP_PUBLIC_URL);
  url.searchParams.set("token", token);
  return url.toString();
}

function addHours(date: Date, hours: number) {
  return new Date(date.getTime() + hours * 60 * 60 * 1000);
}

function addMinutes(date: Date, minutes: number) {
  return new Date(date.getTime() + minutes * 60 * 1000);
}

function addSeconds(date: Date, seconds: number) {
  return new Date(date.getTime() + seconds * 1000);
}

function generateVerificationCode(length: number) {
  const min = 10 ** (length - 1);
  const max = 10 ** length;

  return String(randomInt(min, max));
}

function normalizeGameLogin(gameLogin: string) {
  return gameLogin.trim();
}

// Safe diagnostic log for the verification-resend flow. Never logs code, hash,
// token, password, secret or cookie. The e-mail is included only outside
// production to help dev/staging debugging.
function logResendEvent(event: string, emailNormalized?: string) {
  if (isProduction || !emailNormalized) {
    console.info(`[auth] ${event}`);
    return;
  }

  console.info(`[auth] ${event}`, { email: emailNormalized });
}

// Block trivially guessable passwords equal to the login or e-mail.
function passwordMatchesIdentifier(password: string, login: string, email: string): boolean {
  const localPart = (email.split("@")[0] ?? "").toLowerCase();
  const normalizedPassword = password.toLowerCase();

  return (
    normalizedPassword === login.toLowerCase() ||
    normalizedPassword === email.toLowerCase() ||
    normalizedPassword === localPart
  );
}

// Record a security event whenever reCAPTCHA rejects an auth attempt, capturing
// Google's score/action/error-codes for later diagnosis. Records before the
// error is re-thrown so blocking behaviour is unchanged. Mirrors the pattern in
// account-migration.service.ts (ACCOUNT_MIGRATION_START_REJECTED_RECAPTCHA).
async function recordRecaptchaRejection(
  eventType: "LOGIN_REJECTED_RECAPTCHA" | "REGISTER_REJECTED_RECAPTCHA",
  error: unknown,
  requestInfo: RequestInfo
) {
  const details = error instanceof RecaptchaError ? error.details : null;
  const code = error instanceof AppError ? error.code : "UNKNOWN";

  await securityEventsService.record({
    eventType,
    ip: requestInfo.ip,
    userAgent: requestInfo.userAgent,
    metadata: {
      code,
      score: details?.score ?? null,
      action: details?.action ?? null,
      errorCodes: details?.errorCodes ?? []
    }
  });
}

// hard_block (score < RECAPTCHA_HARD_BLOCK_SCORE): records the rejection with the
// full reCAPTCHA context and throws. Same user-facing block as before Fase 2; the
// dedicated RECAPTCHA_LOW_SCORE code distinguishes it from invalid tokens.
async function blockOnHardRecaptcha(
  eventType: "LOGIN_REJECTED_RECAPTCHA" | "REGISTER_REJECTED_RECAPTCHA",
  verdict: { score: number | null; action: string | null; errorCodes: string[] },
  requestInfo: RequestInfo
): Promise<never> {
  const error = new RecaptchaError(
    400,
    "RECAPTCHA_LOW_SCORE",
    "Verificação de segurança falhou. Tente novamente.",
    { score: verdict.score, action: verdict.action, errorCodes: verdict.errorCodes }
  );
  await recordRecaptchaRejection(eventType, error, requestInfo);
  throw error;
}

export class AuthService {
  async register(
    input: unknown,
    requestInfo: RequestInfo
  ): Promise<AuthenticatedUser | RecaptchaChallengeResult> {
    const parsedInput = registerSchema.parse(input) satisfies RegisterInput;

    let verdict: Awaited<ReturnType<typeof recaptchaService.verify>>;
    try {
      verdict = await recaptchaService.verify(parsedInput.recaptchaToken);
    } catch (error) {
      // Token invalido/ausente/servico indisponivel: bloqueio imediato (Fase 1).
      await recordRecaptchaRejection("REGISTER_REJECTED_RECAPTCHA", error, requestInfo);
      throw error;
    }
    const emailNormalized = normalizeEmail(parsedInput.email);

    const emailDomain = emailNormalized.split("@")[1];

    if (emailDomain && DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) {
      throw new AppError(400, "INVALID_EMAIL", "Este endereço de e-mail não é permitido.");
    }

    const gameLogin = normalizeGameLogin(parsedInput.name);
    const existingUser = await usersRepository.findByNormalizedEmail(emailNormalized);

    if (existingUser) {
      throw new AppError(409, "CONFLICT", "Não foi possível criar a conta.");
    }

    // Reject if this game login is already linked to a site account.
    const existingGameAccount = await prisma.gameAccount.findUnique({
      where: { gameLogin }
    });

    if (existingGameAccount) {
      throw new AppError(409, "CONFLICT", "Não foi possível criar a conta.");
    }

    if (passwordMatchesIdentifier(parsedInput.password, gameLogin, emailNormalized)) {
      throw new AppError(400, "BAD_REQUEST", "A senha não pode ser igual ao seu login ou e-mail.");
    }

    // hard_block: score muito baixo -> bloqueio direto, antes de qualquer efeito
    // colateral (nenhuma conta no jogo e criada).
    if (verdict.outcome === "hard_block") {
      await blockOnHardRecaptcha("REGISTER_REJECTED_RECAPTCHA", verdict, requestInfo);
    }

    // Create the game account in the GF databases first: it is the source of the
    // numeric idnum and enforces login uniqueness at the game side. The site user
    // is only created after the game account exists, so a site account never ends
    // up without a matching game account. Uses the plaintext password (single use,
    // never persisted).
    const createdGfAccount = await this.createGameAccountForRegister(
      gameLogin,
      parsedInput.password,
      requestInfo
    );

    const passwordHash = await passwordService.hashPassword(parsedInput.password);

    // intermediate: em vez de concluir, emite o challenge por e-mail. A conta no
    // jogo ja foi criada acima (precisa do texto puro); o challenge guarda apenas
    // o hash Argon2id + a identidade da conta GF para vincular na conclusao.
    if (verdict.outcome === "intermediate") {
      if (createdGfAccount) {
        // Marcador dedicado: mede orfaos GF gerados por fallback abandonado
        // (conta no jogo criada, usuario do site so nasce ao validar o codigo).
        await securityEventsService.record({
          eventType: "REGISTER_GF_ACCOUNT_CREATED_PENDING_FALLBACK",
          ip: requestInfo.ip,
          userAgent: requestInfo.userAgent,
          metadata: { gameLogin, gameAccountId: createdGfAccount.gameAccountId }
        });
      }

      const challenge = await recaptchaFallbackService.createChallenge({
        email: emailNormalized,
        score: verdict.score,
        payload: {
          purpose: "register",
          gameLogin,
          emailNormalized,
          passwordHash,
          gfAccount: createdGfAccount
            ? {
                gameLogin: createdGfAccount.gameLogin,
                gameAccountId: createdGfAccount.gameAccountId
              }
            : null
        },
        requestInfo
      });

      return toChallengeResult(challenge);
    }

    const user = await this.finalizeRegistration(
      { gameLogin, emailNormalized, passwordHash, gfAccount: createdGfAccount },
      requestInfo
    );

    return getSafeUser(user);
  }

  // Creates the GF game account (when enabled). Extracted so both the direct
  // register path and the fallback path share identical side effects/auditing.
  private async createGameAccountForRegister(
    gameLogin: string,
    password: string,
    requestInfo: RequestInfo
  ): Promise<Awaited<ReturnType<typeof gfLegacyAuthService.createGameAccount>> | null> {
    if (!env.GAME_ACCOUNT_CREATION_ENABLED) {
      return null;
    }

    await securityEventsService.record({
      eventType: "REGISTER_GAME_ACCOUNT_CREATE_ATTEMPT",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: { gameLogin }
    });

    let createdGfAccount: Awaited<ReturnType<typeof gfLegacyAuthService.createGameAccount>>;
    try {
      createdGfAccount = await gfLegacyAuthService.createGameAccount({ gameLogin, password });
    } catch (error) {
      await securityEventsService.record({
        eventType: "REGISTER_GAME_ACCOUNT_CREATE_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          gameLogin,
          reason: error instanceof AppError ? error.code : "unexpected_error"
        }
      });
      throw error;
    }

    await securityEventsService.record({
      eventType: "REGISTER_GAME_ACCOUNT_CREATED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: { gameLogin, gameAccountId: createdGfAccount.gameAccountId }
    });

    return createdGfAccount;
  }

  // Creates the SITE user (and links the already-created GF account), records the
  // creation event and triggers e-mail verification. Shared by the direct path
  // and completeRegisterFallback. Never touches the plaintext password.
  private async finalizeRegistration(
    params: {
      gameLogin: string;
      emailNormalized: string;
      passwordHash: string;
      gfAccount: { gameLogin: string; gameAccountId: string } | null;
    },
    requestInfo: RequestInfo
  ): Promise<User> {
    const { gameLogin, emailNormalized, passwordHash, gfAccount } = params;
    let user: User;

    try {
      user = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const createdUser = await tx.user.create({
          data: {
            name: gameLogin,
            email: emailNormalized,
            emailNormalized,
            passwordHash,
            role: "USER",
            status: "pending_verification",
            emailVerifiedAt: null
          }
        });

        if (gfAccount) {
          await tx.gameAccount.create({
            data: {
              userId: createdUser.id,
              gameLogin: gfAccount.gameLogin,
              gameAccountId: gfAccount.gameAccountId,
              status: "linked",
              linkedAt: now,
              verifiedAt: now,
              migratedAt: null,
              requiresEmailVerification: true,
              requiresPasswordUpdate: false
            }
          });
        }

        return createdUser;
      });
    } catch (error) {
      // The GF account may already exist; the site user could not be persisted.
      // Record a reconciliation marker (no secrets) so support can resolve it.
      await securityEventsService.record({
        eventType: gfAccount
          ? "REGISTER_LOCAL_CREATE_FAILED_AFTER_GF"
          : "REGISTER_LOCAL_CREATE_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          gameLogin,
          gameAccountId: gfAccount?.gameAccountId ?? null
        }
      });
      throw error;
    }

    await securityEventsService.record({
      userId: user.id,
      eventType: gfAccount ? "REGISTER_CREATED" : "REGISTER_CREATED_WITHOUT_GAME_ACCOUNT",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });

    await this.requestEmailVerificationForUser(user, requestInfo);

    return user;
  }

  // Finalizes a registration that was held behind an e-mail fallback challenge.
  async completeRegisterFallback(
    challengeToken: string | undefined,
    code: string | undefined,
    requestInfo: RequestInfo
  ): Promise<AuthenticatedUser> {
    const payload = await recaptchaFallbackService.verifyChallenge(
      challengeToken,
      code,
      "register",
      requestInfo
    );

    if (payload.purpose !== "register") {
      throw new AppError(400, "BAD_REQUEST", "Solicitação inválida.");
    }

    const user = await this.finalizeRegistration(
      {
        gameLogin: payload.gameLogin,
        emailNormalized: payload.emailNormalized,
        passwordHash: payload.passwordHash,
        gfAccount: payload.gfAccount
      },
      requestInfo
    );

    return getSafeUser(user);
  }

  async resendVerification(input: unknown, requestInfo: RequestInfo): Promise<SuccessResponse> {
    const parsedInput = emailOnlySchema.parse(input) satisfies EmailOnlyInput;
    const emailNormalized = normalizeEmail(parsedInput.email);
    logResendEvent("verification email resend requested", emailNormalized);
    const user = await usersService.findByEmail(emailNormalized);

    if (user && !user.emailVerifiedAt && !isBlockedUserStatus(user.status)) {
      const sent = await this.requestEmailVerificationForUser(user, requestInfo, {
        enforceCooldown: true
      });

      logResendEvent(
        sent
          ? "verification email resend sent"
          : "verification email resend blocked by cooldown",
        emailNormalized
      );
    } else {
      // No pending user (not found, already verified, or blocked). Response stays
      // generic so the caller cannot tell whether the e-mail exists.
      logResendEvent("verification email resend ignored (generic response)");
    }

    return emailVerificationGenericResponse;
  }

  async verifyEmail(input: unknown, requestInfo: RequestInfo): Promise<SuccessResponse> {
    const parsedInput = verifyEmailQuerySchema.safeParse(input);

    if (!parsedInput.success) {
      await securityEventsService.record({
        eventType: "EMAIL_VERIFY_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw invalidOrExpiredTokenError;
    }

    const parsedToken = parsedInput.data satisfies VerifyEmailQuery;
    const tokenHash = tokenService.hashToken(parsedToken.token);
    const verificationToken = await prisma.emailVerificationToken.findUnique({
      where: {
        tokenHash
      },
      include: {
        user: true
      }
    });

    if (
      !verificationToken ||
      verificationToken.usedAt ||
      verificationToken.expiresAt <= new Date() ||
      isBlockedUserStatus(verificationToken.user.status)
    ) {
      await securityEventsService.record({
        userId: verificationToken?.userId ?? null,
        eventType: "EMAIL_VERIFY_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw invalidOrExpiredTokenError;
    }

    const now = new Date();
    await prisma.$transaction([
      prisma.emailVerificationToken.update({
        where: { id: verificationToken.id },
        data: { usedAt: now }
      }),
      prisma.user.update({
        where: { id: verificationToken.userId },
        data: {
          emailVerifiedAt: now,
          status:
            verificationToken.user.status === "pending_verification"
              ? "active"
              : verificationToken.user.status
        }
      })
    ]);

    await securityEventsService.record({
      userId: verificationToken.userId,
      eventType: "EMAIL_VERIFIED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });

    return {
      success: true,
      message: "E-mail verificado com sucesso."
    };
  }

  async verifyEmailCode(input: unknown, requestInfo: RequestInfo): Promise<SuccessResponse> {
    const parsedInput = verifyEmailCodeSchema.parse(input) satisfies VerifyEmailCodeInput;
    const emailNormalized = normalizeEmail(parsedInput.email);
    const user = await usersService.findByEmail(emailNormalized);

    if (!user || user.emailVerifiedAt || isBlockedUserStatus(user.status)) {
      await securityEventsService.record({
        userId: user?.id ?? null,
        eventType: "EMAIL_VERIFY_CODE_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw invalidVerificationCodeError;
    }

    const verificationToken = await prisma.emailVerificationToken.findFirst({
      where: {
        userId: user.id,
        usedAt: null
      },
      orderBy: {
        createdAt: "desc"
      }
    });

    if (!verificationToken || !verificationToken.codeHash) {
      await securityEventsService.record({
        userId: user.id,
        eventType: "EMAIL_VERIFY_CODE_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw invalidVerificationCodeError;
    }

    // Atomically claim one attempt slot before checking code to prevent race conditions
    const now = new Date();
    const attemptClaimed = await prisma.emailVerificationToken.updateMany({
      where: {
        id: verificationToken.id,
        usedAt: null,
        expiresAt: { gt: now },
        codeAttemptCount: { lt: 5 }
      },
      data: { codeAttemptCount: { increment: 1 } }
    });

    if (attemptClaimed.count === 0) {
      await securityEventsService.record({
        userId: user.id,
        eventType: "EMAIL_VERIFY_CODE_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw invalidVerificationCodeError;
    }

    const codeHash = tokenService.hashToken(parsedInput.code);

    if (verificationToken.codeHash !== codeHash) {
      await securityEventsService.record({
        userId: user.id,
        eventType: "EMAIL_VERIFY_CODE_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw invalidVerificationCodeError;
    }

    const verifiedAt = new Date();
    await prisma.$transaction([
      prisma.emailVerificationToken.update({
        where: { id: verificationToken.id },
        data: { usedAt: verifiedAt }
      }),
      prisma.user.update({
        where: { id: user.id },
        data: {
          emailVerifiedAt: verifiedAt,
          status: user.status === "pending_verification" ? "active" : user.status
        }
      })
    ]);

    await securityEventsService.record({
      userId: user.id,
      eventType: "EMAIL_VERIFIED_CODE",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });

    return {
      success: true,
      message: "E-mail confirmado com sucesso."
    };
  }

  async forgotPassword(input: unknown, requestInfo: RequestInfo): Promise<SuccessResponse> {
    const parsedInput = emailOnlySchema.parse(input) satisfies EmailOnlyInput;
    const emailNormalized = normalizeEmail(parsedInput.email);
    const user = await usersService.findByEmail(emailNormalized);

    if (user && !isBlockedUserStatus(user.status)) {
      const resetToken = await this.createPasswordResetToken(user.id, requestInfo);
      const resetLink = buildFrontendLink("/reset-password", resetToken);

      await emailService.sendPasswordResetEmail(user.email, resetLink);
      await securityEventsService.record({
        userId: user.id,
        eventType: "PASSWORD_RESET_REQUESTED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
    }

    return forgotPasswordGenericResponse;
  }

  async resetPassword(input: unknown, requestInfo: RequestInfo): Promise<SuccessResponse> {
    const parsedInput = resetPasswordSchema.parse(input) satisfies ResetPasswordInput;
    const tokenHash = tokenService.hashToken(parsedInput.token);
    const resetToken = await prisma.passwordResetToken.findUnique({
      where: {
        tokenHash
      },
      include: {
        user: true
      }
    });

    if (
      !resetToken ||
      resetToken.usedAt ||
      resetToken.expiresAt <= new Date() ||
      isBlockedUserStatus(resetToken.user.status)
    ) {
      await securityEventsService.record({
        userId: resetToken?.userId ?? null,
        eventType: "PASSWORD_RESET_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw invalidOrExpiredTokenError;
    }

    const now = new Date();
    const passwordHash = await passwordService.hashPassword(parsedInput.password);
    const transactionResult = await prisma.$transaction([
      prisma.passwordResetToken.update({
        where: { id: resetToken.id },
        data: { usedAt: now }
      }),
      prisma.user.update({
        where: { id: resetToken.userId },
        data: {
          passwordHash,
          failedLoginCount: 0,
          lockedUntil: null
        }
      }),
      prisma.session.updateMany({
        where: {
          userId: resetToken.userId,
          revokedAt: null
        },
        data: {
          revokedAt: now,
          revokedReason: "password_reset"
        }
      })
    ]);

    await securityEventsService.record({
      userId: resetToken.userId,
      eventType: "PASSWORD_RESET_SUCCESS",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });
    await securityEventsService.record({
      userId: resetToken.userId,
      eventType: "SESSIONS_REVOKED_PASSWORD_RESET",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: {
        count: transactionResult[2].count
      }
    });

    return {
      success: true,
      message: "Senha redefinida com sucesso."
    };
  }

  async login(
    input: unknown,
    requestInfo: RequestInfo
  ): Promise<LoginResult | RecaptchaChallengeResult> {
    const parsedInput = loginSchema.parse(input) satisfies LoginInput;

    let verdict: Awaited<ReturnType<typeof recaptchaService.verify>>;
    try {
      verdict = await recaptchaService.verify(parsedInput.recaptchaToken);
    } catch (error) {
      // Token invalido/ausente/servico indisponivel: bloqueio imediato (Fase 1).
      await recordRecaptchaRejection("LOGIN_REJECTED_RECAPTCHA", error, requestInfo);
      throw error;
    }
    const emailNormalized = normalizeEmail(parsedInput.email);
    const user = await usersService.findByEmail(emailNormalized);

    if (!user) {
      await securityEventsService.record({
        eventType: "LOGIN_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "invalid_credentials"
        }
      });
      throw invalidCredentialsError;
    }

    // Check locked/blocked status BEFORE expensive Argon2id to save CPU
    if (isAccountLocked(user)) {
      await securityEventsService.record({
        userId: user.id,
        eventType: "LOGIN_BLOCKED_ACCOUNT_LOCKED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw invalidCredentialsError;
    }

    if (isBlockedUserStatus(user.status)) {
      await securityEventsService.record({
        userId: user.id,
        eventType: "LOGIN_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "blocked_status"
        }
      });
      throw invalidCredentialsError;
    }

    const passwordMatches = await passwordService.verifyPassword(
      user.passwordHash,
      parsedInput.password
    );

    if (!passwordMatches) {
      const updatedUser = await usersRepository.incrementLoginFailureAtomic(
        user.id,
        env.LOGIN_ACCOUNT_LOCK_MAX_FAILURES,
        env.LOGIN_ACCOUNT_LOCK_MINUTES
      );
      const lockedNow = Boolean(updatedUser.lockedUntil && updatedUser.lockedUntil > new Date());

      await securityEventsService.record({
        userId: user.id,
        eventType: "LOGIN_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "invalid_credentials",
          locked: lockedNow
        }
      });

      if (lockedNow) {
        await securityEventsService.record({
          userId: user.id,
          eventType: "LOGIN_BLOCKED_ACCOUNT_LOCKED",
          ip: requestInfo.ip,
          userAgent: requestInfo.userAgent
        });
      }

      throw invalidCredentialsError;
    }

    if (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerifiedAt) {
      await securityEventsService.record({
        userId: user.id,
        eventType: "LOGIN_BLOCKED_EMAIL_NOT_VERIFIED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw emailNotVerifiedError;
    }

    // Credentials are valid at this point. Only now decide the reCAPTCHA outcome,
    // so we never e-mail a code or reveal account existence for a failed login.
    if (verdict.outcome === "hard_block") {
      await blockOnHardRecaptcha("LOGIN_REJECTED_RECAPTCHA", verdict, requestInfo);
    }

    if (verdict.outcome === "intermediate") {
      const challenge = await recaptchaFallbackService.createChallenge({
        email: user.email,
        score: verdict.score,
        payload: { purpose: "login", userId: user.id },
        requestInfo
      });

      return toChallengeResult(challenge);
    }

    return this.finalizeLogin(user, requestInfo);
  }

  // Issues the session and marks the successful login. Shared by the direct login
  // path and completeLoginFallback.
  private async finalizeLogin(user: User, requestInfo: RequestInfo): Promise<LoginResult> {
    if (env.SINGLE_ACTIVE_SESSION) {
      await sessionsService.revokeActiveSessionsForUser(user.id, "new_login");
    }

    const session = await sessionsService.createSession(user.id, requestInfo);
    const updatedUser = await usersService.markLoginSuccess(user.id);

    await securityEventsService.record({
      userId: user.id,
      eventType: "LOGIN_SUCCESS",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });

    return {
      user: getSafeUser(updatedUser),
      sessionToken: session.sessionToken,
      cookieOptions: getSessionCookieOptions()
    };
  }

  // Finalizes a login held behind an e-mail fallback challenge. Reloads the user
  // and re-checks lock/blocked/e-mail-verified guards, since state may have
  // changed between issuing the challenge and redeeming the code.
  async completeLoginFallback(
    challengeToken: string | undefined,
    code: string | undefined,
    requestInfo: RequestInfo
  ): Promise<LoginResult> {
    const payload = await recaptchaFallbackService.verifyChallenge(
      challengeToken,
      code,
      "login",
      requestInfo
    );

    if (payload.purpose !== "login") {
      throw new AppError(400, "BAD_REQUEST", "Solicitação inválida.");
    }

    const user = await usersService.findById(payload.userId);

    if (
      !user ||
      isAccountLocked(user) ||
      isBlockedUserStatus(user.status) ||
      (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerifiedAt)
    ) {
      throw invalidCredentialsError;
    }

    return this.finalizeLogin(user, requestInfo);
  }

  async logout(
    sessionToken: string | undefined,
    csrfToken: string | undefined,
    requestInfo: RequestInfo
  ) {
    const parsedCookie = authCookieSchema.safeParse({ sessionToken });

    if (!parsedCookie.success) {
      return;
    }

    const session = await sessionsService.findValidSession(parsedCookie.data.sessionToken);

    if (!session) {
      return;
    }

    if (!csrfService.verifyToken(csrfToken, session.csrfTokenHash)) {
      await securityEventsService.record({
        userId: session.user.id,
        eventType: "CSRF_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      throw new AppError(403, "CSRF_FAILED", "Requisição não autorizada.");
    }

    await sessionsService.revokeSession(parsedCookie.data.sessionToken, "logout");

    if (session) {
      await securityEventsService.record({
        userId: session.user.id,
        eventType: "LOGOUT",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
    }
  }

  async issueCsrfToken(
    sessionToken: string | undefined,
    requestInfo: RequestInfo = {}
  ): Promise<string> {
    const parsedCookie = authCookieSchema.safeParse({ sessionToken });

    if (!parsedCookie.success) {
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    const session = await sessionsService.findValidSession(parsedCookie.data.sessionToken);

    if (!session || isBlockedUserStatus(session.user.status)) {
      await securityEventsService.record({
        userId: session?.user.id ?? null,
        eventType: "INVALID_SESSION",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: session ? "blocked_status" : "session_not_found"
        }
      });
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    const csrfToken = csrfService.generateToken();
    await sessionsService.setCsrfTokenHash(session.id, csrfService.hashToken(csrfToken));
    await sessionsService.touch(session.id);

    return csrfToken;
  }

  async getCurrentUser(
    sessionToken: string | undefined,
    requestInfo: RequestInfo = {}
  ): Promise<AuthenticatedUser> {
    const parsedCookie = authCookieSchema.safeParse({ sessionToken });

    if (!parsedCookie.success) {
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    const session = await sessionsService.findValidSession(parsedCookie.data.sessionToken);

    if (!session) {
      await securityEventsService.record({
        eventType: "INVALID_SESSION",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "session_not_found"
        }
      });
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    if (isBlockedUserStatus(session.user.status)) {
      await securityEventsService.record({
        userId: session.user.id,
        eventType: "INVALID_SESSION",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "blocked_status"
        }
      });
      throw new AppError(401, "UNAUTHORIZED", "Não autorizado.");
    }

    await sessionsService.touch(session.id);

    return getSafeUser(session.user);
  }

  async requireVerifiedUser(user: AuthenticatedUser, requestInfo: RequestInfo = {}) {
    if (!env.EMAIL_REQUIRE_VERIFIED || user.emailVerified) {
      return;
    }

    await securityEventsService.record({
      userId: user.id,
      eventType: "SENSITIVE_ACTION_BLOCKED_EMAIL_NOT_VERIFIED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });
    throw emailNotVerifiedError;
  }

  // Returns true when a new verification e-mail was actually sent, false when the
  // resend was throttled by the backend cooldown / hourly cap.
  async requestEmailVerificationForUser(
    user: User,
    requestInfo: RequestInfo,
    options: { enforceCooldown?: boolean } = {}
  ): Promise<boolean> {
    if (options.enforceCooldown) {
      const cooldownDate = addSeconds(
        new Date(),
        -env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS
      );
      const hourlyDate = addHours(new Date(), -1);
      const [recentToken, hourlyCount] = await Promise.all([
        prisma.emailVerificationToken.findFirst({
          where: {
            userId: user.id,
            createdAt: {
              gt: cooldownDate
            }
          }
        }),
        prisma.emailVerificationToken.count({
          where: {
            userId: user.id,
            createdAt: {
              gt: hourlyDate
            }
          }
        })
      ]);

      if (recentToken || hourlyCount >= env.EMAIL_VERIFICATION_MAX_PER_HOUR) {
        return false;
      }
    }

    const verification = await this.createEmailVerificationToken(user, requestInfo);

    await emailService.sendVerificationEmail({
      email: user.email,
      verificationCode: verification.code,
      expiresInMinutes: env.EMAIL_VERIFICATION_EXPIRES_MINUTES
    });
    await securityEventsService.record({
      userId: user.id,
      eventType: "EMAIL_VERIFY_REQUESTED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });

    return true;
  }

  private async createEmailVerificationToken(user: User, requestInfo: RequestInfo) {
    const now = new Date();
    const token = tokenService.generateSecureToken();
    const code = generateVerificationCode(env.EMAIL_VERIFICATION_CODE_LENGTH);
    const tokenHash = tokenService.hashToken(token);
    const codeHash = tokenService.hashToken(code);

    await prisma.$transaction([
      prisma.emailVerificationToken.updateMany({
        where: {
          userId: user.id,
          usedAt: null
        },
        data: {
          usedAt: now
        }
      }),
      prisma.emailVerificationToken.create({
        data: {
          userId: user.id,
          tokenHash,
          codeHash,
          sentToEmail: user.email,
          requestIpHash: tokenService.hashOptionalValue(requestInfo.ip),
          userAgentHash: tokenService.hashOptionalValue(requestInfo.userAgent),
          expiresAt: addMinutes(now, env.EMAIL_VERIFICATION_EXPIRES_MINUTES)
        }
      })
    ]);

    return {
      token,
      code
    };
  }

  private async createPasswordResetToken(userId: string, requestInfo: RequestInfo) {
    const now = new Date();
    const token = tokenService.generateSecureToken();
    const tokenHash = tokenService.hashToken(token);

    await prisma.$transaction([
      prisma.passwordResetToken.updateMany({
        where: {
          userId,
          usedAt: null
        },
        data: {
          usedAt: now
        }
      }),
      prisma.passwordResetToken.create({
        data: {
          userId,
          tokenHash,
          requestedIpHash: tokenService.hashOptionalValue(requestInfo.ip),
          expiresAt: addMinutes(now, env.PASSWORD_RESET_TOKEN_TTL_MINUTES)
        }
      })
    ]);

    return token;
  }
}

export const authService = new AuthService();
