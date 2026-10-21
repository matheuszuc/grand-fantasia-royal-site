import { z } from "zod";
import { gfCompatiblePasswordSchema } from "../security/password-policy.js";

// Dominios de e-mail descartaveis/temporarios conhecidos. Cadastros com esses
// dominios sao recusados para evitar contas de uso unico / abuso.
const DISPOSABLE_EMAIL_DOMAINS = new Set([
  "mailinator.com",
  "guerrillamail.com",
  "tempmail.com",
  "throwam.com",
  "yopmail.com",
  "sharklasers.com",
  "trashmail.com",
  "fakeinbox.com",
  "maildrop.cc",
  "dispostable.com",
  "spamgourmet.com",
  "email.com",
  "email.pt",
  "10minutemail.com",
  "getnada.com"
]);

// E-mail valido (Zod) + bloqueio de dominios descartaveis. Reusado no registro,
// login e demais fluxos que recebem e-mail.
const emailSchema = z
  .string()
  .trim()
  .email()
  .refine(
    (value) => {
      const domain = value.slice(value.lastIndexOf("@") + 1).toLowerCase();
      return !DISPOSABLE_EMAIL_DOMAINS.has(domain);
    },
    { message: "Por favor, use um e-mail válido." }
  );

// Registration username = the GF game login (mid). Must be game-login compatible:
// only lowercase letters a-z and digits 0-9 (no spaces, accents, HTML, or control
// chars). The GF database treats the login as case-sensitive, so uppercase here
// causes in-game login failures; we enforce lowercase to match the game client.
// Alphanumeric-only is inherently XSS-safe.
const nameSchema = z
  .string()
  .trim()
  .min(3, "O nome de usuário deve ter no mínimo 3 caracteres.")
  .max(20, "O nome de usuário deve ter no máximo 20 caracteres.")
  .regex(
    /^[a-z0-9]+$/,
    "Use apenas letras minúsculas (a-z) e números."
  );

export const SUPPORTED_LANGUAGES = ["pt-BR", "en-US", "es", "fr"] as const;
export type SupportedLanguage = (typeof SUPPORTED_LANGUAGES)[number];

export const registerSchema = z.object({
  name: nameSchema,
  email: emailSchema,
  password: gfCompatiblePasswordSchema,
  termsAccepted: z.literal(true, {
    error: "Você precisa aceitar os Termos de Uso e a Política de Privacidade."
  }),
  recaptchaToken: z.string().optional(),
  invitationCode: z.string().trim().max(128).optional(),
  lang: z.enum(SUPPORTED_LANGUAGES).optional()
});

export const loginSchema = z.object({
  email: emailSchema,
  password: z.string().min(1).max(128),
  recaptchaToken: z.string().optional(),
  rememberMe: z.boolean().default(false)
});

export const emailOnlySchema = z.object({
  email: emailSchema
});

export const resendVerificationSchema = z.object({
  email: emailSchema,
  lang: z.enum(SUPPORTED_LANGUAGES).optional()
});

export const forgotPasswordSchema = z.object({
  email: emailSchema,
  lang: z.enum(SUPPORTED_LANGUAGES).optional(),
  recaptchaToken: z.string().optional()
});

export const verifyEmailQuerySchema = z.object({
  token: z.string().min(32)
});

export const verifyEmailCodeSchema = z.object({
  email: emailSchema,
  code: z.string().trim().regex(/^\d{6,8}$/)
});

export const resetPasswordSchema = z.object({
  token: z.string().min(32),
  password: gfCompatiblePasswordSchema
});

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1).max(128),
    newPassword: gfCompatiblePasswordSchema,
    confirmPassword: z.string().min(1).max(20)
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    message: "As senhas nao coincidem.",
    path: ["confirmPassword"]
  });

// reCAPTCHA e-mail fallback: client submits the opaque challenge token + the
// 6-digit code to finalize the original login or registration action.
export const recaptchaFallbackSchema = z.object({
  challengeToken: z.string().min(32),
  code: z.string().trim().regex(/^\d{6}$/),
  purpose: z.enum(["login", "register"]),
  password: z.string().max(20).optional()
});

export const authCookieSchema = z.object({
  sessionToken: z.string().min(32)
});

export const authenticatedUserSchema = z.object({
  id: z.uuid(),
  name: z.string(),
  email: z.email(),
  role: z.string(),
  status: z.string(),
  emailVerified: z.boolean(),
  avatarKey: z.string().nullable()
});

export type RegisterInput = z.infer<typeof registerSchema>;
export type LoginInput = z.infer<typeof loginSchema>;
export type EmailOnlyInput = z.infer<typeof emailOnlySchema>;
export type ResendVerificationInput = z.infer<typeof resendVerificationSchema>;
export type ForgotPasswordInput = z.infer<typeof forgotPasswordSchema>;
export type VerifyEmailQuery = z.infer<typeof verifyEmailQuerySchema>;
export type VerifyEmailCodeInput = z.infer<typeof verifyEmailCodeSchema>;
export type ResetPasswordInput = z.infer<typeof resetPasswordSchema>;
export type ChangePasswordInput = z.infer<typeof changePasswordSchema>;
export type RecaptchaFallbackInput = z.infer<typeof recaptchaFallbackSchema>;
export type AuthenticatedUser = z.infer<typeof authenticatedUserSchema>;
