import { z } from 'zod'
import { formMessages } from '../../../utils/formMessages'
import { passwordFieldSchema } from './passwordPolicy'

export const resetPasswordSchema = z
  .object({
    password: passwordFieldSchema,
    confirmPassword: z.string().min(1, 'Confirme a nova senha.'),
  })
  .refine((data) => data.password === data.confirmPassword, {
    message: formMessages.passwordConfirmation,
    path: ['confirmPassword'],
  })
