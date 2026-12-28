import { createHash, randomInt, timingSafeEqual } from "node:crypto";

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
import { passwordSynchronizationService, pendingRegistrationExpired } from "../security/password-synchronization.service.js";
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
  resendVerificationSchema,
  forgotPasswordSchema,
  loginSchema,
  registerSchema,
  resetPasswordSchema,
  verifyEmailCodeSchema,
  verifyEmailQuerySchema,
  type AuthenticatedUser,
  type ChangePasswordInput,
  type ResendVerificationInput,
  type SupportedLanguage,
  type ForgotPasswordInput,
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
  verifiedUserId?: string;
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

const resetTokenAlreadyUsedError = new AppError(
  400,
  "PASSWORD_RESET_TOKEN_ALREADY_USED",
  "Este link já foi utilizado. Sua senha já foi alterada; faça login ou solicite um novo link."
);

const resetTokenExpiredError = new AppError(
  400,
  "PASSWORD_RESET_TOKEN_EXPIRED",
  "Este link expirou. Solicite um novo link de redefinição."
);

class PasswordResetClaimLostError extends AppError {
  constructor() {
    super(400, "INVALID_OR_EXPIRED_TOKEN", "Token inválido ou expirado.");
  }
}

export type PasswordResetFailureReason =
  | "INVALID"
  | "BLOCKED_USER"
  | "ALREADY_USED"
  | "SUPERSEDED"
  | "EXPIRED"
  | "POLICY";

// Um token so e marcado como usado quando ele mesmo redefine a senha, quando a senha
// e trocada/redefinida por outro caminho, ou quando um novo link e solicitado. Neste
// ultimo caso o novo token nasce com createdAt === usedAt do antigo, e a resposta
// continua generica (o jogador nao alterou a senha).
export function classifyPasswordResetFailure(
  token: { usedAt: Date | null; expiresAt: Date; userBlocked: boolean } | null,
  now: Date,
  supersededByNewRequest: boolean
): PasswordResetFailureReason | null {
  if (!token) return "INVALID";
  if (token.userBlocked) return "BLOCKED_USER";
  if (token.usedAt) return supersededByNewRequest ? "SUPERSEDED" : "ALREADY_USED";
  if (token.expiresAt <= now) return "EXPIRED";
  return null;
}

function passwordResetFailureError(reason: PasswordResetFailureReason) {
  if (reason === "ALREADY_USED") return resetTokenAlreadyUsedError;
  if (reason === "EXPIRED") return resetTokenExpiredError;
  return invalidOrExpiredTokenError;
}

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

function existingEmailRegistrationResult(): PendingVerificationResult {
  return {
    pendingVerification: true,
    code: "PENDING_VERIFICATION",
    retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS
  };
}

function getSafeUser(user: User): AuthenticatedUser {
  return {
    id: user.id,
    name: user.name,
    email: user.email,
    role: user.role,
    status: user.status,
    emailVerified: Boolean(user.emailVerifiedAt),
    avatarKey: user.avatarKey ?? null
  };
}

// Vincula um desafio de login a senha vigente: redefinir a senha invalida o desafio.
function credentialFingerprint(passwordHash: string) {
  return createHash("sha256").update(`login-challenge:${passwordHash}`, "utf8").digest("hex");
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

// Limite TOTAL de codigos errados por usuario na janela, somando reenvios. O link do
// e-mail (token longo) continua valendo mesmo apos esgotar as tentativas de codigo.
const EMAIL_CODE_MAX_ATTEMPTS = 5;
const EMAIL_CODE_ATTEMPT_WINDOW_MINUTES = 24 * 60;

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
const EXISTING_ACCOUNT_NOTICE_COOLDOWN_MS = 30 * 60 * 1000;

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

// Record a security event whenever reCAPTCHA v2 rejects an auth attempt,
// capturing Google's action/error-codes for later diagnosis. Records before
// the error is re-thrown so blocking behaviour is unchanged.
async function recordRecaptchaRejection(
  eventType: "LOGIN_REJECTED_RECAPTCHA" | "REGISTER_REJECTED_RECAPTCHA" | "FORGOT_PASSWORD_REJECTED_RECAPTCHA",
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
      action: details?.action ?? null,
      ...(details?.hostnameValid !== undefined ? { hostnameValid: details.hostnameValid } : {}),
      errorCodes: details?.errorCodes ?? []
    }
  });
}

export class AuthService {
  async register(
    input: unknown,
    requestInfo: RequestInfo
  ): Promise<AuthenticatedUser | RecaptchaChallengeResult | PendingVerificationResult> {
    const parsedInput = registerSchema.parse(input) satisfies RegisterInput;
    const termsAcceptedAt = new Date();

    try {
      await recaptchaService.verify(parsedInput.recaptchaToken, "register");
    } catch (error) {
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
    if (passwordMatchesIdentifier(parsedInput.password, gameLogin, emailNormalized)) {
      throw new AppError(400, "PASSWORD_MATCHES_IDENTIFIER", "A senha não pode ser igual ao seu login ou e-mail.");
    }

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
        && (!ownPending || pendingRegistrationExpired(ownPending) || ownPending.gameLogin === gameLogin)
        && !existingGameAccount
        && (!existingPendingGameAccount || existingPendingGameAccount.userId === existingUser.id || pendingRegistrationExpired(existingPendingGameAccount))
        && await passwordService.verifyPassword(existingUser.passwordHash, parsedInput.password);

      if (resumable) {
        if (!ownPending || pendingRegistrationExpired(ownPending)) {
          try {
            await passwordSynchronizationService.renewPendingRegistration(existingUser, gameLogin, parsedInput.password);
          } catch (error) {
            if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") return existingEmailRegistrationResult();
            throw error;
          }
        }
        return this.resumePendingRegistration(existingUser, requestInfo);
      }

      // E-mail ja cadastrado: responde igual a um cadastro pendente para nao
      // confirmar publicamente que o e-mail existe (anti-enumeracao). O dono de
      // uma conta ativa recebe um aviso por e-mail com o login.
      if (existingUser.status === "active") {
        await this.notifyExistingAccount(existingUser, parsedInput.lang ?? "pt-BR", requestInfo);
      }
      return existingEmailRegistrationResult();
    }

    if (existingGameAccount) {
      throw new AppError(409, "GAME_LOGIN_LINKED", "Não foi possível criar a conta.");
    }

    if (existingPendingGameAccount && !pendingRegistrationExpired(existingPendingGameAccount)) {
      throw new AppError(409, "GAME_LOGIN_PENDING", "Não foi possível criar a conta.");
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

  // No maximo um aviso por conta a cada EXISTING_ACCOUNT_NOTICE_COOLDOWN_MS;
  // falhas de envio nunca alteram a resposta publica do cadastro.
  private async notifyExistingAccount(user: User, lang: SupportedLanguage, requestInfo: RequestInfo) {
    const recentlySent = await prisma.securityEvent.findFirst({
      where: {
        userId: user.id,
        eventType: "REGISTER_EXISTING_ACCOUNT_NOTICE",
        createdAt: { gt: new Date(Date.now() - EXISTING_ACCOUNT_NOTICE_COOLDOWN_MS) },
        metadata: { path: ["noticeSent"], equals: true }
      },
      select: { id: true }
    });

    let noticeSent = false;
    if (!recentlySent) {
      try {
        await emailService.sendExistingAccountEmail(user.email, {
          login: user.name,
          loginLink: new URL("/login", env.APP_PUBLIC_URL).toString(),
          forgotPasswordLink: new URL("/forgot-password", env.APP_PUBLIC_URL).toString()
        }, lang);
        noticeSent = true;
      } catch {
        console.info("[auth] existing account notice delivery failed");
      }
    }

    await securityEventsService.record({
      userId: user.id,
      eventType: "REGISTER_EXISTING_ACCOUNT_NOTICE",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: { noticeSent, throttled: Boolean(recentlySent) }
    });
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
        codeAttemptCount: { lt: EMAIL_CODE_MAX_ATTEMPTS }
      },
      select: { id: true }
    }));
    const delivery = await this.requestEmailVerificationForUser(user, requestInfo);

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
    if (user) return new AppError(409, "CONFLICT", "Não foi possível criar a conta.");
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
    const parsedInput = resendVerificationSchema.parse(input) satisfies ResendVerificationInput;
    const emailNormalized = normalizeEmail(parsedInput.email);
    logResendEvent("verification email resend requested", emailNormalized);
    const user = await usersService.findByEmail(emailNormalized);

    if (user && !user.emailVerifiedAt && !isBlockedUserStatus(user.status)) {
      const reservation = user.status === "pending_verification"
        ? await passwordSynchronizationService.getPendingRegistrationState(user.id)
        : "linked";

      if (reservation === "missing" || reservation === "expired") {
        // A new code could never activate the account: the temporary game hash
        // is gone. Tell the real owner (by e-mail) to resume the registration.
        await this.requestRegistrationResume(user, reservation, parsedInput.lang ?? "pt-BR", requestInfo);
        logResendEvent("verification email resend requires registration resume", emailNormalized);
      } else {
        const delivery = await this.requestEmailVerificationForUser(user, requestInfo);

        logResendEvent(
          delivery.sent
            ? "verification email resend sent"
            : "verification email resend blocked by cooldown or quota",
          emailNormalized
        );
      }
      // Cooldown ativo ou cadastro a retomar nao alteram a resposta: um
      // codigo/mensagem proprio revelaria que o e-mail pertence a uma conta pendente.
    } else {
      // No pending user (not found, already verified, or blocked). Response stays
      // generic so the caller cannot tell whether the e-mail exists.
      logResendEvent("verification email resend ignored (generic response)");
    }

    return this.resendVerificationGenericResponse();
  }

  // Pending registration without a usable reservation: invalidate codes that can
  // no longer complete and e-mail resume instructions (throttled like resends).
  // Never throws on delivery failure, so the public response stays generic.
  private async requestRegistrationResume(
    user: User,
    reservation: "missing" | "expired",
    lang: SupportedLanguage,
    requestInfo: RequestInfo
  ) {
    const now = new Date();
    const invalidated = await prisma.emailVerificationToken.updateMany({
      where: { userId: user.id, usedAt: null },
      data: { usedAt: now }
    });
    const recentlySent = await prisma.securityEvent.findFirst({
      where: {
        userId: user.id,
        eventType: "EMAIL_VERIFICATION_RESEND_REQUIRES_REGISTRATION_RESUME",
        createdAt: { gt: new Date(now.getTime() - env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS * 1000) },
        metadata: { path: ["resumeEmailSent"], equals: true }
      },
      select: { id: true }
    });

    let resumeEmailSent = false;
    if (!recentlySent) {
      try {
        await emailService.sendRegistrationResumeEmail(user.email, new URL("/register", env.APP_PUBLIC_URL).toString(), lang);
        resumeEmailSent = true;
      } catch {
        logResendEvent("registration resume email delivery failed");
      }
    }

    await securityEventsService.record({
      userId: user.id,
      eventType: "EMAIL_VERIFICATION_RESEND_REQUIRES_REGISTRATION_RESUME",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: {
        reason: reservation === "missing" ? "REGISTRATION_RESERVATION_MISSING" : "REGISTRATION_RESERVATION_EXPIRED",
        invalidatedTokens: invalidated.count,
        resumeEmailSent,
        throttled: Boolean(recentlySent)
      }
    });
  }

  resendVerificationGenericResponse(): SuccessResponse {
    return { ...emailVerificationGenericResponse, retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS };
  }

  forgotPasswordGenericResponse(): SuccessResponse {
    return forgotPasswordGenericResponse;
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
      verifiedUserId: verificationToken.userId,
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
        codeAttemptCount: { lt: EMAIL_CODE_MAX_ATTEMPTS }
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

    const codeHash = tokenService.hashShortCode(parsedInput.code);

    const codeMatches = verificationToken.codeHash.length === codeHash.length
      && timingSafeEqual(Buffer.from(verificationToken.codeHash, "utf8"), Buffer.from(codeHash, "utf8"));

    if (!codeMatches) {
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
      verifiedUserId: verificationToken.userId,
      message: "E-mail confirmado com sucesso."
    };
  }

  async forgotPassword(input: unknown, requestInfo: RequestInfo): Promise<SuccessResponse> {
    const parsedInput = forgotPasswordSchema.parse(input) satisfies ForgotPasswordInput;

    try {
      await recaptchaService.verify(parsedInput.recaptchaToken, "forgot_password");
    } catch (error) {
      await recordRecaptchaRejection("FORGOT_PASSWORD_REJECTED_RECAPTCHA", error, requestInfo);
      throw error;
    }

    const emailNormalized = normalizeEmail(parsedInput.email);
    const user = await usersService.findByEmail(emailNormalized);

    if (user && !isBlockedUserStatus(user.status)) {
      const resetToken = await this.createPasswordResetToken(user.id, requestInfo);
      const resetLink = buildFrontendLink("/reset-password", resetToken);

      await emailService.sendPasswordResetEmail(user.email, resetLink, parsedInput.lang);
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
    const recordFailure = (reason: PasswordResetFailureReason, userId: string | null, code: string) =>
      securityEventsService.record({
        userId,
        eventType: "PASSWORD_RESET_FAILED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        metadata: { code, reasonCode: reason }
      });

    const parsed = resetPasswordSchema.safeParse(input);
    if (!parsed.success) {
      const passwordIssue = parsed.error.issues.some((issue) => issue.path[0] === "password");
      await recordFailure(
        passwordIssue ? "POLICY" : "INVALID",
        null,
        passwordIssue ? "PASSWORD_FORMAT_INVALID" : "BAD_REQUEST"
      );
      throw parsed.error;
    }
    const parsedInput = parsed.data satisfies ResetPasswordInput;
    const tokenHash = tokenService.hashToken(parsedInput.token);
    const resetToken = await prisma.passwordResetToken.findUnique({
      where: {
        tokenHash
      },
      include: {
        user: true
      }
    });

    const classify = async (token: typeof resetToken, now: Date) => {
      const superseded = token?.usedAt
        ? (await prisma.passwordResetToken.count({
            where: {
              userId: token.userId,
              id: { not: token.id },
              createdAt: { gte: new Date(token.usedAt.getTime() - 2_000), lte: new Date(token.usedAt.getTime() + 2_000) }
            }
          })) > 0
        : false;
      return classifyPasswordResetFailure(
        token && { usedAt: token.usedAt, expiresAt: token.expiresAt, userBlocked: isBlockedUserStatus(token.user.status) },
        now,
        superseded
      );
    };

    const failure = await classify(resetToken, new Date());
    if (failure || !resetToken) {
      const reason = failure ?? "INVALID";
      const error = passwordResetFailureError(reason);
      await recordFailure(reason, resetToken?.userId ?? null, error.code);
      throw error;
    }

    try {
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
          // Envio concorrente (duplo clique): outro request consumiu o token primeiro.
          if (claimed.count !== 1) throw new PasswordResetClaimLostError();
  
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
    } catch (error) {
      if (!(error instanceof PasswordResetClaimLostError)) throw error;
      const current = await prisma.passwordResetToken.findUnique({ where: { id: resetToken.id }, include: { user: true } });
      const reason = (await classify(current, new Date())) ?? "ALREADY_USED";
      const publicError = passwordResetFailureError(reason);
      await recordFailure(reason, resetToken.userId, publicError.code);
      throw publicError;
    }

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

    try {
      await recaptchaService.verify(parsedInput.recaptchaToken, "login");
    } catch (error) {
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
    // nao criar um oraculo temporal de enumeracao. O bloqueio temporario nao vale
    // para um IP de onde o proprio usuario ja entrou: senao qualquer pessoa manteria
    // a vitima trancada errando a senha de proposito.
    const lockBypassedByKnownIp = isAccountLocked(user)
      && await sessionsService.isKnownLoginIp(user.id, requestInfo.ip);
    if (isAccountLocked(user) && !lockBypassedByKnownIp) {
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

    if (env.ADMIN_LOGIN_EMAIL_CODE_REQUIRED && user.role === "ADMIN") {
      const challenge = await recaptchaFallbackService.createChallenge({
        email: user.email,
        score: null,
        payload: {
          purpose: "login",
          userId: user.id,
          rememberMe: parsedInput.rememberMe,
          credentialFingerprint: credentialFingerprint(user.passwordHash)
        },
        requestInfo
      });
      await securityEventsService.record({
        userId: user.id,
        eventType: "ADMIN_LOGIN_SECOND_FACTOR_REQUIRED",
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent
      });
      return toChallengeResult(challenge);
    }

    return this.finalizeLogin(user, requestInfo, parsedInput.rememberMe, lockBypassedByKnownIp);
  }

  // Issues the session and marks the successful login. Shared by the direct login
  // path and completeLoginFallback.
  private async finalizeLogin(
    user: User,
    requestInfo: RequestInfo,
    rememberMe = false,
    allowLockedFromKnownIp = false
  ): Promise<LoginResult> {
    const { session, updatedUser } = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      const current = await tx.user.findUnique({ where: { id: user.id } });
      if (!current || current.passwordHash !== user.passwordHash || isBlockedUserStatus(current.status)
          || (isAccountLocked(current) && !allowLockedFromKnownIp)
          || (env.EMAIL_REQUIRE_VERIFIED && !current.emailVerifiedAt)) {
        throw invalidCredentialsError;
      }
      if (env.SINGLE_ACTIVE_SESSION) {
        await tx.session.updateMany({ where: { userId: user.id, revokedAt: null },
          data: { revokedAt: new Date(), revokedReason: "new_login" } });
      }
      const session = await sessionsService.createSession(user.id, requestInfo, rememberMe, tx);
      const updatedUser = await tx.user.update({ where: { id: user.id },
        data: { failedLoginCount: 0, lastFailedLoginAt: null, lockedUntil: null, lastLoginAt: new Date() } });
      return { session, updatedUser };
    });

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
      (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerifiedAt) ||
      (payload.credentialFingerprint !== undefined
        && payload.credentialFingerprint !== credentialFingerprint(user.passwordHash)) ||
      // Um desafio sem vinculo com a senha nao pode concluir o login de um ADMIN.
      (env.ADMIN_LOGIN_EMAIL_CODE_REQUIRED && user.role === "ADMIN" && payload.credentialFingerprint === undefined)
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

    const csrfToken = csrfService.deriveTokenForSession(parsedCookie.data.sessionToken);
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
    requestInfo: RequestInfo
  ): Promise<{ sent: boolean; retryAfterSeconds: number }> {
    const reservation = await prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      const now = Date.now();
      const tokens = await tx.emailVerificationToken.findMany({
        where: { userId: user.id, createdAt: { gt: new Date(now - Math.max(3600, env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS) * 1000) } },
        orderBy: { createdAt: "desc" },
        take: env.EMAIL_VERIFICATION_MAX_PER_HOUR
      });
      const latest = tokens[0];
      const cooldownUntil = latest ? latest.createdAt.getTime() + env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS * 1000 : 0;
      const hourlyTokens = tokens.filter(token => token.createdAt.getTime() > now - 3600_000);
      const capToken = hourlyTokens[env.EMAIL_VERIFICATION_MAX_PER_HOUR - 1];
      const hourlyUntil = capToken ? capToken.createdAt.getTime() + 3600_000 : 0;
      const retryAfterSeconds = Math.max(0, Math.ceil((Math.max(cooldownUntil, hourlyUntil) - now) / 1000));
      if (retryAfterSeconds > 0) return { verification: null, retryAfterSeconds };
      return this.createEmailVerificationToken(user, requestInfo, tx);
    });
    const verification = reservation.verification;
    if (!verification) return { sent: false, retryAfterSeconds: reservation.retryAfterSeconds };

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

  private async createEmailVerificationToken(user: User, requestInfo: RequestInfo, tx: Prisma.TransactionClient) {
    const now = new Date();
    const token = tokenService.generateSecureToken();
    const code = generateVerificationCode(env.EMAIL_VERIFICATION_CODE_LENGTH);
    const tokenHash = tokenService.hashToken(token);
    const codeHash = tokenService.hashShortCode(code);

    await tx.emailVerificationToken.updateMany({
      where: { userId: user.id, usedAt: null }, data: { usedAt: now }
    });
    // Falhas de codigo sao por usuario, nao por token: o novo codigo herda as tentativas
    // ja gastas na janela, senao cada reenvio zeraria o contador. Le apos invalidar os
    // anteriores, entao nenhuma tentativa concorrente nesses tokens fica de fora.
    const recentTokens = await tx.emailVerificationToken.findMany({
      where: { userId: user.id, createdAt: { gte: addMinutes(now, -EMAIL_CODE_ATTEMPT_WINDOW_MINUTES) } },
      select: { codeAttemptCount: true, createdAt: true }
    });
    // Nao emita um codigo inutilizavel nem prolongue a janela a cada reenvio.
    const blockedUntil = Math.max(0, ...recentTokens
      .filter(recent => recent.codeAttemptCount >= EMAIL_CODE_MAX_ATTEMPTS)
      .map(recent => addMinutes(recent.createdAt, EMAIL_CODE_ATTEMPT_WINDOW_MINUTES).getTime()));
    if (blockedUntil >= now.getTime()) {
      return { verification: null, retryAfterSeconds: Math.floor((blockedUntil - now.getTime()) / 1000) + 1 };
    }
    const inheritedAttempts = Math.max(0, ...recentTokens.map(recent => recent.codeAttemptCount));
    const verificationToken = await tx.emailVerificationToken.create({
      data: { userId: user.id, tokenHash, codeHash, sentToEmail: user.email, codeAttemptCount: inheritedAttempts,
        requestIpHash: tokenService.hashOptionalValue(requestInfo.ip),
        userAgentHash: tokenService.hashOptionalValue(requestInfo.userAgent),
        expiresAt: addMinutes(now, env.EMAIL_VERIFICATION_EXPIRES_MINUTES) }
    });

    return {
      verification: { id: verificationToken.id, code },
      retryAfterSeconds: 0
    };
  }

  // Link de "esqueci minha senha" disparado pela equipe (transferencia de conta): mesmo
  // token/e-mail do fluxo publico; a redefinicao sincroniza a senha com o jogo.
  async sendPasswordResetLink(
    user: { id: string; email: string },
    requestInfo: RequestInfo,
    existingToken?: string
  ) {
    const resetToken = existingToken ?? await this.createPasswordResetToken(user.id, requestInfo);
    await emailService.sendPasswordResetEmail(user.email, buildFrontendLink("/reset-password", resetToken));
    await securityEventsService.record({
      userId: user.id,
      eventType: "PASSWORD_RESET_REQUESTED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: { source: "ADMIN_TRANSFER" }
    });
  }

  // Invalida os links pendentes e cria um novo com createdAt === usedAt dos antigos, para
  // que um link antigo seja classificado como "substituido" (resposta generica), nao
  // "ja utilizado". Aceita a transacao do chamador (troca de e-mail admin).
  async issuePasswordResetToken(db: Prisma.TransactionClient, userId: string, requestInfo: RequestInfo, now = new Date()) {
    const token = tokenService.generateSecureToken();
    const tokenHash = tokenService.hashToken(token);

    await db.passwordResetToken.updateMany({
      where: {
        userId,
        usedAt: null
      },
      data: {
        usedAt: now
      }
    });
    await db.passwordResetToken.create({
      data: {
        userId,
        tokenHash,
        requestedIpHash: tokenService.hashOptionalValue(requestInfo.ip),
        createdAt: now,
        expiresAt: addMinutes(now, env.PASSWORD_RESET_TOKEN_TTL_MINUTES)
      }
    });

    return token;
  }

  private createPasswordResetToken(userId: string, requestInfo: RequestInfo) {
    return prisma.$transaction((tx) => this.issuePasswordResetToken(tx, userId, requestInfo));
  }
}

export const authService = new AuthService();
