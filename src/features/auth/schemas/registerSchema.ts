import { z } from 'zod'
import { formMessages } from '../../../utils/formMessages'
import { passwordFieldSchema } from './passwordPolicy'

// GF-compatible: only lowercase letters a-z and digits 0-9. The game login is
// case-sensitive, so uppercase breaks in-game login even with the account created.
const usernameRegex = /^[a-z0-9]+$/

// Sentinel message; Register.tsx swaps it for the localized text.
export const PASSWORD_MATCHES_IDENTIFIER = 'PASSWORD_MATCHES_IDENTIFIER'

// Mirrors the backend check: password equal to login, e-mail or e-mail local part (case-insensitive).
export function passwordMatchesIdentifier(password: string, username: string, email: string) {
  const normalized = password.toLowerCase()
  if (!normalized) return false
  const normalizedEmail = email.trim().toLowerCase()
  const localPart = normalizedEmail.split('@')[0] ?? ''
  return [username.trim().toLowerCase(), normalizedEmail, localPart].some((value) => value && value === normalized)
}
export const registerSchema = z
  .object({
    username: z
      .string()
      .min(1, 'Nome de usuário obrigatório.')
      .min(3, formMessages.username)
      .max(20, formMessages.username)
      .regex(usernameRegex, formMessages.username),
    email: z.string().min(1, formMessages.requiredEmail).email(formMessages.invalidEmail),
    password: passwordFieldSchema,
    confirmPassword: z.string().min(1, 'Confirme sua senha.'),
    terms: z
      .boolean()
      .refine((value) => value, 'Você precisa aceitar os Termos de Uso e a Política de Privacidade.'),
    recaptchaToken: z.string().optional(),
    invitationCode: z.string().optional(),
  })
  .refine((data) => !passwordMatchesIdentifier(data.password, data.username, data.email), {
    message: PASSWORD_MATCHES_IDENTIFIER,
    path: ['password'],
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: formMessages.passwordConfirmation,
    path: ['confirmPassword'],
  })
