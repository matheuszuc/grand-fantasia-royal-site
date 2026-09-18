import { Resend } from "resend";

import { env, isDevelopment, isProduction } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { createExternalRequestSignal } from "../../utils/external-http.js";
import type { SupportedLanguage } from "../auth/auth.schemas.js";

type PasswordResetTexts = {
  subject: string;
  heading: string;
  intro: string;
  cta: string;
  ignore: string;
};

const PASSWORD_RESET_TEXTS: Record<SupportedLanguage, PasswordResetTexts> = {
  "pt-BR": {
    subject: "Redefina sua senha no Grand Fantasia Royal",
    heading: "Redefina sua senha",
    intro: "Use o link abaixo para criar uma nova senha.",
    cta: "Redefinir senha",
    ignore: "Se você não solicitou a redefinição, ignore esta mensagem."
  },
  "en-US": {
    subject: "Reset your password on Grand Fantasia Royal",
    heading: "Reset password",
    intro: "Use the link below to create a new password.",
    cta: "Reset password",
    ignore: "If you did not request this reset, ignore this message."
  },
  es: {
    subject: "Restablece tu contraseña en Grand Fantasia Royal",
    heading: "Restablecer contraseña",
    intro: "Usa el enlace abajo para crear una nueva contraseña.",
    cta: "Restablecer contraseña",
    ignore: "Si no solicitaste este restablecimiento, ignora este mensaje."
  },
  fr: {
    subject: "Réinitialisez votre mot de passe sur Grand Fantasia Royal",
    heading: "Réinitialiser le mot de passe",
    intro: "Utilisez le lien ci-dessous pour créer un nouveau mot de passe.",
    cta: "Réinitialiser le mot de passe",
    ignore: "Si vous n'avez pas demandé cette réinitialisation, ignorez ce message."
  }
};

function buildPasswordResetEmail(resetLink: string, lang: SupportedLanguage) {
  const texts = PASSWORD_RESET_TEXTS[lang];

  return {
    subject: texts.subject,
    html: `
      <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
        <h1 style="margin: 0 0 16px;">${texts.heading}</h1>
        <p>${texts.intro}</p>
        <p><a href="${resetLink}">${texts.cta}</a></p>
        <p>${texts.ignore}</p>
      </div>
    `,
    text: `${texts.cta}: ${resetLink}\n\n${texts.ignore}`
  };
}

export class TimeoutResend extends Resend {
  constructor(key: string, private readonly timeoutMs: number) {
    super(key);
  }

  override fetchRequest<T>(path: string, options: {} = {}) {
    return super.fetchRequest<T>(path, {
      ...(options as RequestInit),
      signal: createExternalRequestSignal(this.timeoutMs)
    });
  }
}

type VerificationEmailInput = {
  email: string;
  verificationCode: string;
  expiresInMinutes: number;
};

function assertEmailProviderAllowed() {
  if (isProduction && env.EMAIL_PROVIDER === "console") {
    throw new Error("EMAIL_PROVIDER=console is not allowed in production.");
  }
}

// Code-only verification email. Intentionally no clickable verification link:
// in local/staging a link built from FRONTEND_URL can point to the wrong
// port/domain and fail. The manual code is the only verification path.
function buildVerificationEmail(input: VerificationEmailInput) {
  const subject = "Seu código de verificação — Grand Fantasia Royal";
  const text = [
    "Olá!",
    "",
    "Seu código de verificação do Grand Fantasia Royal é:",
    "",
    input.verificationCode,
    "",
    "Digite este código na tela de verificação do site para confirmar seu e-mail.",
    "",
    `Este código expira em ${input.expiresInMinutes} minutos.`,
    "",
    "Se você não criou uma conta no Grand Fantasia Royal, ignore este e-mail."
  ].join("\n");
  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
      <h1 style="margin: 0 0 16px;">Seu código de verificação</h1>
      <p>Olá! Seu código de verificação do Grand Fantasia Royal é:</p>
      <p style="font-size: 32px; font-weight: 800; letter-spacing: 8px; margin: 24px 0;">${input.verificationCode}</p>
      <p>Digite este código na tela de verificação do site para confirmar seu e-mail.</p>
      <p>Este código expira em ${input.expiresInMinutes} minutos.</p>
      <p>Se você não criou uma conta no Grand Fantasia Royal, ignore este e-mail.</p>
    </div>
  `;

  return {
    subject,
    text,
    html
  };
}

// Additional-verification e-mail sent when reCAPTCHA returns an intermediate
// score. Same code-only pattern as the account verification e-mail.
function buildRecaptchaFallbackEmail(input: VerificationEmailInput) {
  const subject = "Verificação adicional — Grand Fantasia Royal";
  const text = [
    "Olá!",
    "",
    "Detectamos que sua última ação exigiu uma verificação adicional de segurança.",
    "Seu código de verificação é:",
    "",
    input.verificationCode,
    "",
    "Digite este código na tela de verificação para continuar.",
    "",
    `Este código expira em ${input.expiresInMinutes} minutos.`,
    "",
    "Se não foi você, ignore este e-mail."
  ].join("\n");
  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
      <h1 style="margin: 0 0 16px;">Verificação adicional de segurança</h1>
      <p>Detectamos que sua última ação exigiu uma verificação adicional. Seu código é:</p>
      <p style="font-size: 32px; font-weight: 800; letter-spacing: 8px; margin: 24px 0;">${input.verificationCode}</p>
      <p>Digite este código na tela de verificação para continuar.</p>
      <p>Este código expira em ${input.expiresInMinutes} minutos.</p>
      <p>Se não foi você, ignore este e-mail.</p>
    </div>
  `;

  return {
    subject,
    text,
    html
  };
}

function getResendErrorMessage(error: unknown) {
  if (!error || typeof error !== "object") {
    return error instanceof Error ? error.message : "";
  }

  const maybeError = error as {
    message?: unknown;
    name?: unknown;
    statusCode?: unknown;
    status?: unknown;
  };

  return [
    maybeError.message,
    maybeError.name,
    maybeError.statusCode,
    maybeError.status
  ]
    .filter((value) => value !== undefined && value !== null)
    .join(" ");
}

function isTestingDomainRestriction(error: unknown) {
  const message = getResendErrorMessage(error).toLowerCase();

  return (
    message.includes("403") &&
    message.includes("testing") &&
    message.includes("domain")
  );
}

function handleResendError(error: unknown): never {
  if (isDevelopment && isTestingDomainRestriction(error)) {
    console.warn(
      "Com onboarding@resend.dev, envie apenas para o e-mail da conta Resend ou verifique um domínio próprio."
    );
  }

  throw new AppError(
    503,
    "SERVICE_UNAVAILABLE",
    "Não foi possível enviar o e-mail agora. Tente novamente em instantes."
  );
}

export class EmailService {
  private getResendClient() {
    if (!env.RESEND_API_KEY) {
      throw new Error("RESEND_API_KEY is required when EMAIL_PROVIDER=resend.");
    }

    return new TimeoutResend(env.RESEND_API_KEY, env.EXTERNAL_HTTP_TIMEOUT_MS);
  }

  async sendVerificationEmail(input: VerificationEmailInput) {
    assertEmailProviderAllowed();

    if (env.EMAIL_PROVIDER === "console") {
      // Console provider is dev-only (blocked in production by
      // assertEmailProviderAllowed), so printing the code here is safe.
      console.info("[dev-email] Verification code", {
        to: input.email,
        verificationCode: input.verificationCode
      });
      return;
    }

    try {
      const message = buildVerificationEmail(input);
      const result = await this.getResendClient().emails.send({
        from: env.EMAIL_FROM,
        to: input.email,
        subject: message.subject,
        html: message.html,
        text: message.text
      });

      if (result.error) {
        handleResendError(result.error);
      }
    } catch (error) {
      handleResendError(error);
    }
  }

  async sendRecaptchaFallbackEmail(input: VerificationEmailInput) {
    assertEmailProviderAllowed();

    if (env.EMAIL_PROVIDER === "console") {
      console.info("[dev-email] reCAPTCHA fallback code", {
        to: input.email,
        verificationCode: input.verificationCode
      });
      return;
    }

    try {
      const message = buildRecaptchaFallbackEmail(input);
      const result = await this.getResendClient().emails.send({
        from: env.EMAIL_FROM,
        to: input.email,
        subject: message.subject,
        html: message.html,
        text: message.text
      });

      if (result.error) {
        handleResendError(result.error);
      }
    } catch (error) {
      handleResendError(error);
    }
  }

  async sendPasswordResetEmail(email: string, resetLink: string, lang: SupportedLanguage = "pt-BR") {
    assertEmailProviderAllowed();

    if (env.EMAIL_PROVIDER === "console") {
      console.info("[dev-email] Password reset email", {
        to: email,
        resetLink,
        lang
      });
      return;
    }

    try {
      const message = buildPasswordResetEmail(resetLink, lang);
      const result = await this.getResendClient().emails.send({
        from: env.EMAIL_FROM,
        to: email,
        subject: message.subject,
        html: message.html,
        text: message.text
      });

      if (result.error) {
        handleResendError(result.error);
      }
    } catch (error) {
      handleResendError(error);
    }
  }
}

export const emailService = new EmailService();
