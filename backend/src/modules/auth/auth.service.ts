import { randomInt } from "node:crypto";

import { Prisma, type User } from "@prisma/client";

import { env, isProduction } from "../../config/env.js";
import { getSessionCookieOptions } from "../../config/cookies.js";
import { prisma } from "../../database/prisma.js";
import { normalizeEmail } from "../../utils/normalize-email.js";
import { DISPOSABLE_EMAIL_DOMAINS } from "../../config/disposable-email-domains.js";
import { emailService } from "../email/email.service.js";
import { sessionsService } from "../sessions/sessions.service.js";
import { csrfService } from "../security/csrf.service.js";
import { passwordService } from "../security/password.service.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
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
import { invitationsService } from "../invitations/invitations.service.js";
import { AppError, RecaptchaError } from "../../utils/safe-error.js";
import {
  authCookieSchema,
  changePasswordSchema,
  emailOnlySchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailCodeSchema,
  verifyEmailQuerySchema,
  type AuthenticatedUser,
  type ChangePasswordInput,
  type EmailOnlyInput,
  type LoginInput,
  type RegisterInput,
  type ResetPasswordInput,
  type VerifyEmailCodeInput,
  type VerifyEmailQuery
} from "./auth.schemas.js";

type RequestInfo = {
  requestId?: string;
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

export function isPendingVerificationResult(
  value: unknown
): value is PendingVerificationResult {
  return Boolean(value) && typeof value === "object" && "pendingVerification" in (value as object);
}

type SuccessResponse = {
  success: true;
  code?: string;
  message: string;
  retryAfterSeconds?: number;
};

export type PendingVerificationResult = {
  pendingVerification: true;
  code: "PENDING_VERIFICATION" | "PENDING_WITHOUT_VALID_TOKEN";
  retryAfterSeconds: number;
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
  code: "PENDING_VERIFICATION",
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

export function loginFailureReasonCode(input: {
  userFound: boolean;
  passwordMatches?: boolean;
  status?: string;
  locked?: boolean;
}) {
  if (!input.userFound) return "USER_NOT_FOUND";
  if (input.locked) return "ACCOUNT_LOCKED";
  if (input.status === "suspended" || input.status === "deleted") return "ACCOUNT_DISABLED";
  if (input.passwordMatches === false) return "INVALID_PASSWORD";
  if (input.status === "pending_verification") return "PENDING_VERIFICATION";
  return "UNKNOWN_AUTH_FAILURE";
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
async function recordRecaptchaRejection(
  eventType: "LOGIN_REJECTED_RECAPTCHA" | "REGISTER_REJECTED_RECAPTCHA",
  error: unknown,
  requestInfo: RequestInfo,
  userId?: string | null
) {
  const details = error instanceof RecaptchaError ? error.details : null;
  const code = error instanceof AppError ? error.code : "UNKNOWN";

  await securityEventsService.record({
    eventType,
    userId,
    ip: requestInfo.ip,
    userAgent: requestInfo.userAgent,
    metadata: {
      code,
      reasonCode: details?.reasonCode ?? code,
      score: details?.score ?? null,
      ...(details?.requiredScore !== undefined ? { requiredScore: details.requiredScore } : {}),
      action: details?.action ?? null,
      ...(details?.expectedAction !== undefined ? { expectedAction: details.expectedAction } : {}),
      ...(details?.hostnameValid !== undefined ? { hostnameValid: details.hostnameValid } : {}),
      ...(details?.actionValid !== undefined ? { actionValid: details.actionValid } : {}),
      ...(details?.scoreValid !== undefined ? { scoreValid: details.scoreValid } : {}),
      ...(details?.timestampValid !== undefined ? { timestampValid: details.timestampValid } : {}),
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
    {
      reasonCode: "SCORE_BELOW_HARD_BLOCK_THRESHOLD",
      score: verdict.score,
      requiredScore: env.RECAPTCHA_HARD_BLOCK_SCORE,
      action: verdict.action,
      expectedAction: eventType === "LOGIN_REJECTED_RECAPTCHA" ? "login" : "register",
      hostnameValid: true,
      actionValid: true,
      scoreValid: false,
      timestampValid: true,
      errorCodes: verdict.errorCodes
    }
  );
  await recordRecaptchaRejection(eventType, error, requestInfo);
  throw error;
}

export class AuthService {
  async register(
    input: unknown,
    requestInfo: RequestInfo
  ): Promise<AuthenticatedUser | RecaptchaChallengeResult | PendingVerificationResult> {
    const parsedInput = registerSchema.parse(input) satisfies RegisterInput;
    const termsAcceptedAt = new Date();

    let verdict: Awaited<ReturnType<typeof recaptchaService.verify>>;
    try {
      verdict = await recaptchaService.verify(parsedInput.recaptchaToken, "register");
    } catch (error) {
      // Token invalido/ausente/servico indisponivel: bloqueio imediato (Fase 1).
      await recordRecaptchaRejection("REGISTER_REJECTED_RECAPTCHA", error, requestInfo);
      throw error;
    }
    const emailNormalized = normalizeEmail(parsedInput.email);
    const invitation = await invitationsService.resolveCode(parsedInput.invitationCode);

    const emailDomain = emailNormalized.split("@")[1];

    if (emailDomain && DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) {
      throw new AppError(400, "INVALID_EMAIL", "Este endereço de e-mail não é permitido.");
    }

    const gameLogin = normalizeGameLogin(parsedInput.name);
    const existingUser = await usersRepository.findByNormalizedEmail(emailNormalized);
    const [existingGameAccount, existingPendingGameAccount] = await Promise.all([
      prisma.gameAccount.findUnique({ where: { gameLogin } }),
      prisma.pendingGameAccount.findUnique({ where: { gameLogin } })
    ]);

    if (existingUser) {
      const ownPending = existingPendingGameAccount?.userId === existingUser.id
        ? existingPendingGameAccount
        : await prisma.pendingGameAccount.findUnique({ where: { userId: existingUser.id } });
      const resumable = existingUser.status === "pending_verification"
        && !existingUser.emailVerifiedAt
        && ownPending?.gameLogin === gameLogin
        && await passwordService.verifyPassword(existingUser.passwordHash, parsedInput.password);

      if (resumable) {
        return this.resumePendingRegistration(existingUser, requestInfo);
      }

      throw new AppError(409, "EMAIL_ALREADY_EXISTS", "Não foi possível criar a conta.");
    }

    if (existingGameAccount) {
      throw new AppError(409, "GAME_LOGIN_LINKED", "Não foi possível criar a conta.");
    }

    if (existingPendingGameAccount) {
      throw new AppError(409, "GAME_LOGIN_PENDING", "Não foi possível criar a conta.");
    }

    if (passwordMatchesIdentifier(parsedInput.password, gameLogin, emailNormalized)) {
      throw new AppError(400, "BAD_REQUEST", "A senha não pode ser igual ao seu login ou e-mail.");
    }

    // hard_block: score muito baixo -> bloqueio direto, antes de qualquer efeito
    // colateral (nenhuma conta no jogo e criada).
    if (verdict.outcome === "hard_block") {
      await blockOnHardRecaptcha("REGISTER_REJECTED_RECAPTCHA", verdict, requestInfo);
    }

    // No intermediate score, no account is created on either side. The challenge
    // stores only an Argon2id verifier; the client must submit the password again
    // after the e-mail code, while it is available only in request memory.
    if (verdict.outcome === "intermediate") {
      const passwordHash = await passwordService.hashPassword(parsedInput.password);
      const challenge = await recaptchaFallbackService.createChallenge({
        email: emailNormalized,
        score: verdict.score,
        payload: {
          purpose: "register",
          gameLogin,
          emailNormalized,
          passwordHash,
          termsAcceptedAt: termsAcceptedAt.toISOString(),
          invitationCodeId: invitation?.id,
          inviterUserId: invitation?.inviterUserId
        },
        requestInfo
      });

      return toChallengeResult(challenge);
    }

    const user = await this.finalizeRegistration(
      gameLogin,
      emailNormalized,
      parsedInput.password,
      termsAcceptedAt,
      requestInfo,
      invitation
    );

    return getSafeUser(user);
  }

  private async resumePendingRegistration(
    user: User,
    requestInfo: RequestInfo
  ): Promise<PendingVerificationResult> {
    const hasValidToken = Boolean(await prisma.emailVerificationToken.findFirst({
      where: {
        userId: user.id,
        usedAt: null,
        expiresAt: { gt: new Date() },
        codeAttemptCount: { lt: 5 }
      },
      select: { id: true }
    }));
    const delivery = await this.requestEmailVerificationForUser(user, requestInfo, {
      enforceCooldown: hasValidToken
    });

    return {
      pendingVerification: true,
      code: hasValidToken ? "PENDING_VERIFICATION" : "PENDING_WITHOUT_VALID_TOKEN",
      retryAfterSeconds: delivery.retryAfterSeconds
    };
  }

  private async registrationConflictAfterRace(emailNormalized: string, gameLogin: string) {
    const [user, linked, pending] = await Promise.all([
      usersRepository.findByNormalizedEmail(emailNormalized),
      prisma.gameAccount.findUnique({ where: { gameLogin } }),
      prisma.pendingGameAccount.findUnique({ where: { gameLogin } })
    ]);
    if (user) return new AppError(409, "EMAIL_ALREADY_EXISTS", "Não foi possível criar a conta.");
    if (linked) return new AppError(409, "GAME_LOGIN_LINKED", "Não foi possível criar a conta.");
    if (pending) return new AppError(409, "GAME_LOGIN_PENDING", "Não foi possível criar a conta.");
    return new AppError(409, "CONFLICT", "Não foi possível criar a conta.");
  }

  private async finalizeRegistration(
    gameLogin: string,
    emailNormalized: string,
    password: string,
    termsAcceptedAt: Date,
    requestInfo: RequestInfo,
    invitation: { id: string; inviterUserId: string } | null = null
  ): Promise<User> {
    try {
      const user = await passwordSynchronizationService.createSynchronizedAccount({
        gameLogin,
        email: emailNormalized,
        password,
        termsAcceptedAt,
        requestInfo,
        invitation: invitation ? { invitationCodeId: invitation.id, inviterUserId: invitation.inviterUserId } : null
      });
      await this.requestEmailVerificationForUser(user, requestInfo);
      return user;
    } catch (error) {
      if (error instanceof AppError) throw error;
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw await this.registrationConflictAfterRace(emailNormalized, gameLogin);
      }
      throw error;
    }
  }

  // Finalizes a registration that was held behind an e-mail fallback challenge.
  async completeRegisterFallback(
    challengeToken: string | undefined,
    code: string | undefined,
    password: string | undefined,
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

    if (!password || !(await passwordService.verifyPassword(payload.passwordHash, password))) {
      throw new AppError(400, "INVALID_OR_EXPIRED_TOKEN", "Solicitacao invalida ou expirada.");
    }

    const termsAcceptedAt = new Date(payload.termsAcceptedAt);
    if (Number.isNaN(termsAcceptedAt.getTime())) {
      throw new AppError(400, "INVALID_OR_EXPIRED_TOKEN", "Solicitacao invalida ou expirada.");
    }

    const invitation = payload.invitationCodeId && payload.inviterUserId
      ? { id: payload.invitationCodeId, inviterUserId: payload.inviterUserId }
      : null;
    const user = await this.finalizeRegistration(
      payload.gameLogin,
      payload.emailNormalized,
      password,
      termsAcceptedAt,
      requestInfo,
      invitation
    );

    return getSafeUser(user);
  }

  async resendVerification(input: unknown, requestInfo: RequestInfo): Promise<SuccessResponse> {
    const parsedInput = emailOnlySchema.parse(input) satisfies EmailOnlyInput;
    const emailNormalized = normalizeEmail(parsedInput.email);
    logResendEvent("verification email resend requested", emailNormalized);
    const user = await usersService.findByEmail(emailNormalized);

    if (user && !user.emailVerifiedAt && !isBlockedUserStatus(user.status)) {
      const delivery = await this.requestEmailVerificationForUser(user, requestInfo, {
        enforceCooldown: true
      });

      logResendEvent(
        delivery.sent
          ? "verification email resend sent"
          : "verification email resend blocked by cooldown",
        emailNormalized
      );
      return {
        ...emailVerificationGenericResponse,
        retryAfterSeconds: delivery.retryAfterSeconds,
        code: delivery.sent ? "PENDING_VERIFICATION" : "RATE_LIMITED",
        message: delivery.sent ? emailVerificationGenericResponse.message
          : `Aguarde ${delivery.retryAfterSeconds}s para reenviar. Você pode confirmar com o código já recebido.`
      };
    } else {
      // No pending user (not found, already verified, or blocked). Response stays
      // generic so the caller cannot tell whether the e-mail exists.
      logResendEvent("verification email resend ignored (generic response)");
    }

    return { ...emailVerificationGenericResponse, retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS };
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

    await passwordSynchronizationService.activatePendingGameAccount({
      userId: verificationToken.userId,
      verificationTokenId: verificationToken.id,
      requestInfo
    });

    await securityEventsService.record({
      userId: verificationToken.userId,
      eventType: "EMAIL_VERIFIED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });

    return {
      success: true,
      code: "EMAIL_VERIFIED",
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

    await passwordSynchronizationService.activatePendingGameAccount({
      userId: user.id,
      verificationTokenId: verificationToken.id,
      requestInfo
    });

    await securityEventsService.record({
      userId: user.id,
      eventType: "EMAIL_VERIFIED_CODE",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });

    return {
      success: true,
      code: "EMAIL_VERIFIED",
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

    await passwordSynchronizationService.synchronize({
      userId: resetToken.userId,
      newPassword: parsedInput.password,
      source: "SITE_RESET",
      requestInfo,
      siteMutation: async (tx, { now }) => {
        const claimed = await tx.passwordResetToken.updateMany({
          where: { id: resetToken.id, usedAt: null, expiresAt: { gt: now } },
          data: { usedAt: now }
        });
        if (claimed.count !== 1) throw invalidOrExpiredTokenError;

        await tx.passwordResetToken.updateMany({
          where: { userId: resetToken.userId, id: { not: resetToken.id }, usedAt: null },
          data: { usedAt: now }
        });
        const revoked = await tx.session.updateMany({
          where: { userId: resetToken.userId, revokedAt: null },
          data: { revokedAt: now, revokedReason: "password_reset" }
        });
        return { revokedSessions: revoked.count };
      }
    });

    return {
      success: true,
      message: "Senha redefinida com sucesso."
    };
  }

  async changePassword(
    sessionToken: string | undefined,
    input: unknown,
    requestInfo: RequestInfo
  ): Promise<SuccessResponse> {
    if (!sessionToken) throw new AppError(401, "UNAUTHORIZED", "Nao autorizado.");
    const session = await sessionsService.findValidSession(sessionToken);
    if (!session) throw new AppError(401, "UNAUTHORIZED", "Sessao invalida ou expirada.");

    const parsedInput = changePasswordSchema.parse(input) satisfies ChangePasswordInput;
    await passwordSynchronizationService.synchronize({
      userId: session.userId,
      currentPassword: parsedInput.currentPassword,
      newPassword: parsedInput.newPassword,
      source: "SITE_CHANGE",
      requestInfo
    });

    return { success: true, message: "Senha alterada no site e no jogo. Faca login novamente." };
  }

  async login(
    input: unknown,
    requestInfo: RequestInfo
  ): Promise<LoginResult | RecaptchaChallengeResult> {
    const parsedInput = loginSchema.parse(input) satisfies LoginInput;
    const emailNormalized = normalizeEmail(parsedInput.email);
    // Associacao apenas para telemetria interna. A resposta publica permanece
    // identica e nunca informa se o e-mail existe.
    const user = await usersService.findByEmail(emailNormalized);

    let verdict: Awaited<ReturnType<typeof recaptchaService.verify>>;
    try {
      verdict = await recaptchaService.verify(parsedInput.recaptchaToken, "login");
    } catch (error) {
      // Token invalido/ausente/servico indisponivel: bloqueio imediato (Fase 1).
      await recordRecaptchaRejection("LOGIN_REJECTED_RECAPTCHA", error, requestInfo, user?.id);
      throw error;
    }

    if (!user) {
      await passwordService.verifyLoginPassword(undefined, parsedInput.password);
      await securityEventsService.record({
        eventType: "LOGIN_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "invalid_credentials",
          reasonCode: loginFailureReasonCode({ userFound: false })
        }
      });
      throw invalidCredentialsError;
    }

    // Conta inexistente, bloqueada e suspensa pagam o mesmo custo Argon2id para
    // nao criar um oraculo temporal de enumeracao.
    if (isAccountLocked(user)) {
      await passwordService.verifyLoginPassword(undefined, parsedInput.password);
      await securityEventsService.record({
        userId: user.id,
        eventType: "LOGIN_BLOCKED_ACCOUNT_LOCKED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: { reasonCode: loginFailureReasonCode({ userFound: true, locked: true }) }
      });
      throw invalidCredentialsError;
    }

    if (isBlockedUserStatus(user.status)) {
      await passwordService.verifyLoginPassword(undefined, parsedInput.password);
      await securityEventsService.record({
        userId: user.id,
        eventType: "LOGIN_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "blocked_status",
          reasonCode: loginFailureReasonCode({ userFound: true, status: user.status })
        }
      });
      throw invalidCredentialsError;
    }

    const passwordMatches = await passwordService.verifyLoginPassword(
      user.passwordHash,
      parsedInput.password
    );

    if (!passwordMatches) {
      const updatedUser = await usersRepository.incrementLoginFailureAtomic(
        user.id,
        env.LOGIN_ACCOUNT_LOCK_MAX_FAILURES,
        env.LOGIN_ACCOUNT_LOCK_MINUTES,
        env.LOGIN_SOFT_THROTTLE_BASE_SECONDS
      );
      const lockedNow = Boolean(updatedUser.lockedUntil && updatedUser.lockedUntil > new Date());

      await securityEventsService.record({
        userId: user.id,
        eventType: "LOGIN_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: {
          reason: "invalid_credentials",
          reasonCode: loginFailureReasonCode({ userFound: true, passwordMatches: false }),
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
        userAgent: requestInfo.userAgent,
        metadata: { reasonCode: user.status === "pending_verification" ? "PENDING_VERIFICATION" : "EMAIL_NOT_VERIFIED" }
      });
      throw emailNotVerifiedError;
    }

    // Credentials are valid at this point. Only now decide the reCAPTCHA outcome,
    // so we never e-mail a code or reveal account existence for a failed login.
    if (verdict.outcome === "hard_block") {
      const error = new RecaptchaError(
        400,
        "RECAPTCHA_LOW_SCORE",
        "Verificação de segurança falhou. Tente novamente.",
        {
          reasonCode: "SCORE_BELOW_HARD_BLOCK_THRESHOLD",
          score: verdict.score,
          requiredScore: env.RECAPTCHA_HARD_BLOCK_SCORE,
          action: verdict.action,
          expectedAction: "login",
          hostnameValid: true,
          actionValid: true,
          scoreValid: false,
          timestampValid: true,
          errorCodes: verdict.errorCodes
        }
      );
      await recordRecaptchaRejection("LOGIN_REJECTED_RECAPTCHA", error, requestInfo, user.id);
      throw error;
    }

    if (verdict.outcome === "intermediate") {
      const challenge = await recaptchaFallbackService.createChallenge({
        email: user.email,
        score: verdict.score,
        payload: { purpose: "login", userId: user.id, rememberMe: parsedInput.rememberMe },
        requestInfo
      });

      return toChallengeResult(challenge);
    }

    return this.finalizeLogin(user, requestInfo, parsedInput.rememberMe);
  }

  // Issues the session and marks the successful login. Shared by the direct login
  // path and completeLoginFallback.
  private async finalizeLogin(user: User, requestInfo: RequestInfo, rememberMe = false): Promise<LoginResult> {
    if (env.SINGLE_ACTIVE_SESSION) {
      await sessionsService.revokeActiveSessionsForUser(user.id, "new_login");
    }

    const session = await sessionsService.createSession(user.id, requestInfo, rememberMe);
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
      cookieOptions: getSessionCookieOptions(rememberMe)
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

    return this.finalizeLogin(user, requestInfo, payload.rememberMe);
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
        userAgent: requestInfo.userAgent,
        metadata: { reasonCode: csrfToken ? "CSRF_MISMATCH" : "CSRF_TOKEN_MISSING", path: "/auth/logout", method: "POST" }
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

  // Both registration and resends count as deliveries. Report the remaining wait
  // without replacing the existing code when throttled.
  async requestEmailVerificationForUser(
    user: User,
    requestInfo: RequestInfo,
    options: { enforceCooldown?: boolean } = {}
  ): Promise<{ sent: boolean; retryAfterSeconds: number }> {
    if (options.enforceCooldown) {
      const now = Date.now();
      const tokens = await prisma.emailVerificationToken.findMany({
        where: { userId: user.id, usedAt: null, createdAt: { gt: new Date(now - Math.max(3600, env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS) * 1000) } },
        orderBy: { createdAt: "desc" }
      });
      const latest = tokens[0];
      const cooldownUntil = latest ? latest.createdAt.getTime() + env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS * 1000 : 0;
      const hourlyTokens = tokens.filter(token => token.createdAt.getTime() > now - 3600_000);
      const capToken = hourlyTokens[env.EMAIL_VERIFICATION_MAX_PER_HOUR - 1];
      const hourlyUntil = capToken ? capToken.createdAt.getTime() + 3600_000 : 0;
      const retryAfterSeconds = Math.max(0, Math.ceil((Math.max(cooldownUntil, hourlyUntil) - now) / 1000));
      if (retryAfterSeconds > 0) return { sent: false, retryAfterSeconds };
    }

    const verification = await this.createEmailVerificationToken(user, requestInfo);

    try {
      await emailService.sendVerificationEmail({
        email: user.email,
        verificationCode: verification.code,
        expiresInMinutes: env.EMAIL_VERIFICATION_EXPIRES_MINUTES
      });
    } catch {
      await prisma.emailVerificationToken.updateMany({
        where: { id: verification.id, usedAt: null },
        data: { usedAt: new Date() }
      });
      throw new AppError(
        503,
        "EMAIL_DELIVERY_FAILED_AFTER_CREATE",
        "Não foi possível enviar o e-mail de verificação."
      );
    }
    await securityEventsService.record({
      userId: user.id,
      eventType: "EMAIL_VERIFY_REQUESTED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent
    });

    return { sent: true, retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS };
  }

  private async createEmailVerificationToken(user: User, requestInfo: RequestInfo) {
    const now = new Date();
    const token = tokenService.generateSecureToken();
    const code = generateVerificationCode(env.EMAIL_VERIFICATION_CODE_LENGTH);
    const tokenHash = tokenService.hashToken(token);
    const codeHash = tokenService.hashToken(code);

    const [, verificationToken] = await prisma.$transaction([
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
      id: verificationToken.id,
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
