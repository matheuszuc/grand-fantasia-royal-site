import { z } from 'zod'
import { formMessages } from '../../../utils/formMessages'
import { PASSWORD_REGEX, passwordPolicyMessage } from './passwordPolicy'

export const resetPasswordSchema = z
  .object({
    password: z.string().min(1, formMessages.requiredPassword).regex(PASSWORD_REGEX, passwordPolicyMessage),
    confirmPassword: z.string().min(1, 'Confirme a nova senha.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: formMessages.passwordConfirmation,
    path: ['confirmPassword'],
  })
