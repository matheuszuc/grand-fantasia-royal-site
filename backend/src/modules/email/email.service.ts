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

type ExistingAccountTexts = {
  subject: string;
  heading: string;
  intro: string;
  loginLabel: string;
  signIn: string;
  forgot: string;
  ignore: string;
};

const EXISTING_ACCOUNT_TEXTS: Record<SupportedLanguage, ExistingAccountTexts> = {
  "pt-BR": {
    subject: "Você já tem uma conta no GF Royal",
    heading: "Você já tem uma conta no GF Royal",
    intro: "Alguém tentou criar uma nova conta com este e-mail, mas ele já pertence a uma conta ativa.",
    loginLabel: "Seu login",
    signIn: "Entrar",
    forgot: "Esqueci a senha",
    ignore: "Se não foi você, ignore este e-mail. Nenhuma alteração foi feita na sua conta."
  },
  "en-US": {
    subject: "You already have a GF Royal account",
    heading: "You already have a GF Royal account",
    intro: "Someone tried to create a new account with this e-mail, but it already belongs to an active account.",
    loginLabel: "Your login",
    signIn: "Sign in",
    forgot: "Forgot password",
    ignore: "If this wasn't you, ignore this e-mail. Nothing was changed on your account."
  },
  es: {
    subject: "Ya tienes una cuenta en GF Royal",
    heading: "Ya tienes una cuenta en GF Royal",
    intro: "Alguien intentó crear una cuenta nueva con este correo, pero ya pertenece a una cuenta activa.",
    loginLabel: "Tu login",
    signIn: "Iniciar sesión",
    forgot: "Olvidé mi contraseña",
    ignore: "Si no fuiste tú, ignora este correo. No se hizo ningún cambio en tu cuenta."
  },
  fr: {
    subject: "Vous avez déjà un compte sur GF Royal",
    heading: "Vous avez déjà un compte sur GF Royal",
    intro: "Quelqu'un a essayé de créer un nouveau compte avec cet e-mail, mais il appartient déjà à un compte actif.",
    loginLabel: "Votre identifiant",
    signIn: "Se connecter",
    forgot: "Mot de passe oublié",
    ignore: "Si ce n'était pas vous, ignorez cet e-mail. Aucune modification n'a été apportée à votre compte."
  }
};

function escapeHtml(value: string) {
  return value.replace(/[&<>"']/g, (char) => `&#${char.charCodeAt(0)};`);
}

// Sent when someone registers with an e-mail that already has an active
// account; the public register response stays the generic pending one.
export function buildExistingAccountEmail(
  input: { login: string; loginLink: string; forgotPasswordLink: string },
  lang: SupportedLanguage
) {
  const texts = EXISTING_ACCOUNT_TEXTS[lang];

  return {
    subject: texts.subject,
    html: `
      <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
        <h1 style="margin: 0 0 16px;">${texts.heading}</h1>
        <p>${texts.intro}</p>
        <p>${texts.loginLabel}: <strong>${escapeHtml(input.login)}</strong></p>
        <p><a href="${input.loginLink}">${texts.signIn}</a> · <a href="${input.forgotPasswordLink}">${texts.forgot}</a></p>
        <p>${texts.ignore}</p>
      </div>
    `,
    text: [
      texts.heading,
      "",
      texts.intro,
      "",
      `${texts.loginLabel}: ${input.login}`,
      "",
      `${texts.signIn}: ${input.loginLink}`,
      `${texts.forgot}: ${input.forgotPasswordLink}`,
      "",
      texts.ignore
    ].join("\n")
  };
}

type RegistrationResumeTexts = {
  subject: string;
  heading: string;
  intro: string;
  instructions: string;
  fields: [string, string, string];
  outcome: string;
  cta: string;
  forgot: string;
  ignore: string;
};

const REGISTRATION_RESUME_TEXTS: Record<SupportedLanguage, RegistrationResumeTexts> = {
  "pt-BR": {
    subject: "Retome seu cadastro no Grand Fantasia Royal",
    heading: "Seu cadastro precisa ser retomado",
    intro: "A reserva da sua conta de jogo expirou antes da confirmação do e-mail.",
    instructions: "Volte à página de cadastro e informe novamente:",
    fields: ["o mesmo e-mail;", "o mesmo login;", "sua senha."],
    outcome: "Se os dados forem válidos, sua reserva será recriada e você poderá concluir a verificação normalmente.",
    cta: "Retomar cadastro",
    forgot: "Não lembra a senha? Use \"Esqueci minha senha\" no login para definir uma nova e depois retome o cadastro com ela.",
    ignore: "Se você não criou uma conta no Grand Fantasia Royal, ignore este e-mail."
  },
  "en-US": {
    subject: "Resume your Grand Fantasia Royal registration",
    heading: "Your registration needs to be resumed",
    intro: "Your game account reservation expired before your e-mail was confirmed.",
    instructions: "Go back to the registration page and enter again:",
    fields: ["the same e-mail;", "the same login;", "your password."],
    outcome: "If the details are valid, your reservation will be recreated and you can finish verification normally.",
    cta: "Resume registration",
    forgot: "Forgot your password? Use \"Forgot password\" on the login page to set a new one, then resume registration with it.",
    ignore: "If you did not create a Grand Fantasia Royal account, ignore this e-mail."
  },
  es: {
    subject: "Retoma tu registro en Grand Fantasia Royal",
    heading: "Tu registro debe ser retomado",
    intro: "La reserva de tu cuenta de juego expiró antes de confirmar el correo.",
    instructions: "Vuelve a la página de registro e ingresa nuevamente:",
    fields: ["el mismo correo;", "el mismo login;", "tu contraseña."],
    outcome: "Si los datos son válidos, tu reserva se creará de nuevo y podrás completar la verificación normalmente.",
    cta: "Retomar registro",
    forgot: "¿No recuerdas la contraseña? Usa \"Olvidé mi contraseña\" en el inicio de sesión para definir una nueva y luego retoma el registro con ella.",
    ignore: "Si no creaste una cuenta en Grand Fantasia Royal, ignora este correo."
  },
  fr: {
    subject: "Reprenez votre inscription sur Grand Fantasia Royal",
    heading: "Votre inscription doit être reprise",
    intro: "La réservation de votre compte de jeu a expiré avant la confirmation de l'e-mail.",
    instructions: "Revenez à la page d'inscription et saisissez à nouveau :",
    fields: ["le même e-mail ;", "le même identifiant ;", "votre mot de passe."],
    outcome: "Si les informations sont valides, votre réservation sera recréée et vous pourrez terminer la vérification normalement.",
    cta: "Reprendre l'inscription",
    forgot: "Mot de passe oublié ? Utilisez « Mot de passe oublié » sur la page de connexion pour en définir un nouveau, puis reprenez l'inscription avec celui-ci.",
    ignore: "Si vous n'avez pas créé de compte Grand Fantasia Royal, ignorez cet e-mail."
  }
};

// Sent instead of a verification code when the pending game reservation is
// gone. The link carries no token or password: it only opens /register.
export function buildRegistrationResumeEmail(resumeLink: string, lang: SupportedLanguage) {
  const texts = REGISTRATION_RESUME_TEXTS[lang];

  return {
    subject: texts.subject,
    html: `
      <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
        <h1 style="margin: 0 0 16px;">${texts.heading}</h1>
        <p>${texts.intro}</p>
        <p>${texts.instructions}</p>
        <ul>${texts.fields.map((field) => `<li>${field}</li>`).join("")}</ul>
        <p>${texts.outcome}</p>
        <p><a href="${resumeLink}">${texts.cta}</a></p>
        <p>${texts.forgot}</p>
        <p>${texts.ignore}</p>
      </div>
    `,
    text: [
      texts.heading,
      "",
      texts.intro,
      "",
      texts.instructions,
      ...texts.fields.map((field) => `- ${field}`),
      "",
      texts.outcome,
      "",
      `${texts.cta}: ${resumeLink}`,
      "",
      texts.forgot,
      "",
      texts.ignore
    ].join("\n")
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

function buildEmailChangedNoticeEmail(input: { discordDisconnected: boolean }) {
  const subject = "O e-mail da sua conta foi alterado — Grand Fantasia Royal";
  const discordLine = input.discordDisconnected
    ? "O Discord vinculado à conta também foi desconectado."
    : "";
  const text = [
    "Olá!",
    "",
    "O e-mail da sua conta foi alterado. Se não foi você, entre em contato com o suporte.",
    ...(discordLine ? ["", discordLine] : [])
  ].join("\n");
  const html = `
    <div style="font-family: Arial, sans-serif; color: #0f172a; line-height: 1.6;">
      <h1 style="margin: 0 0 16px;">O e-mail da sua conta foi alterado</h1>
      <p>O e-mail da sua conta foi alterado. Se não foi você, entre em contato com o suporte.</p>
      ${discordLine ? `<p>${discordLine}</p>` : ""}
    </div>
  `;

  return { subject, text, html };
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

  async sendRegistrationResumeEmail(email: string, resumeLink: string, lang: SupportedLanguage = "pt-BR") {
    assertEmailProviderAllowed();

    if (env.EMAIL_PROVIDER === "console") {
      console.info("[dev-email] Registration resume email", {
        to: email,
        resumeLink,
        lang
      });
      return;
    }

    try {
      const message = buildRegistrationResumeEmail(resumeLink, lang);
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

  async sendExistingAccountEmail(
    email: string,
    input: { login: string; loginLink: string; forgotPasswordLink: string },
    lang: SupportedLanguage = "pt-BR"
  ) {
    assertEmailProviderAllowed();

    if (env.EMAIL_PROVIDER === "console") {
      console.info("[dev-email] Existing account notice", { to: email, ...input, lang });
      return;
    }

    try {
      const message = buildExistingAccountEmail(input, lang);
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
  async sendEmailChangedNotice(input: { email: string; discordDisconnected: boolean }) {
    assertEmailProviderAllowed();

    if (env.EMAIL_PROVIDER === "console") {
      console.info("[dev-email] Email changed notice", { to: input.email, discordDisconnected: input.discordDisconnected });
      return;
    }

    await this.sendMessage(input.email, buildEmailChangedNoticeEmail(input));
  }

  private async sendMessage(to: string, message: { subject: string; text: string; html: string }) {
    try {
      const result = await this.getResendClient().emails.send({
        from: env.EMAIL_FROM,
        to,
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
