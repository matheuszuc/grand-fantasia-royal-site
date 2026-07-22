import { z } from 'zod'
import { formMessages } from '../../../utils/formMessages'
import { PASSWORD_REGEX } from './passwordPolicy'

export const changePasswordSchema = z
  .object({
    currentPassword: z.string().min(1, formMessages.requiredPassword),
    newPassword: z.string().min(1, formMessages.requiredPassword).regex(PASSWORD_REGEX, formMessages.passwordStrength),
    confirmPassword: z.string().min(1, 'Confirme a nova senha.'),
  })
  .refine((value) => value.newPassword === value.confirmPassword, {
    message: formMessages.passwordConfirmation,
    path: ['confirmPassword'],
  })

export type ChangePasswordFormValues = z.infer<typeof changePasswordSchema>
