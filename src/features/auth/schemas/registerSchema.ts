import { z } from 'zod'
import { formMessages } from '../../../utils/formMessages'
import { PASSWORD_REGEX } from './passwordPolicy'

// GF-compatible: only lowercase letters a-z and digits 0-9. The game login is
// case-sensitive, so uppercase breaks in-game login even with the account created.
const usernameRegex = /^[a-z0-9]+$/
export const registerSchema = z
  .object({
    username: z
      .string()
      .min(1, 'Nome de usuário obrigatório.')
      .min(3, formMessages.username)
      .max(20, formMessages.username)
      .regex(usernameRegex, formMessages.username),
    email: z.string().min(1, formMessages.requiredEmail).email(formMessages.invalidEmail),
    password: z.string().min(1, formMessages.requiredPassword).regex(PASSWORD_REGEX, formMessages.passwordStrength),
    confirmPassword: z.string().min(1, 'Confirme sua senha.'),
    terms: z
      .boolean()
      .refine((value) => value, 'Você precisa aceitar os Termos de Uso e a Política de Privacidade.'),
    recaptchaToken: z.string().optional(),
    invitationCode: z.string().optional(),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: formMessages.passwordConfirmation,
    path: ['confirmPassword'],
  })
