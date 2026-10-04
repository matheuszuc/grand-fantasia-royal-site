import { z } from 'zod'
import { formMessages } from '../../../utils/formMessages'

// Mirrors backend/src/modules/security/password-policy.ts (backend is the source of truth).
export const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d@!]{8,20}$/

export function hasInvalidPasswordSymbol(value: string) {
  return /[^A-Za-z\d@!]/.test(value)
}

export function getPasswordRuleStatus(value: string) {
  return {
    minLength: value.length >= 8 && value.length <= 20,
    letter: /[A-Za-z]/.test(value),
    number: /\d/.test(value),
    invalidSymbol: hasInvalidPasswordSymbol(value),
  }
}

// Simbolo diferente de @ e ! ganha mensagem propria; o resto usa a mensagem geral.
export const passwordFieldSchema = z
  .string()
  .min(1, formMessages.requiredPassword)
  .superRefine((value, ctx) => {
    if (!value) return
    if (hasInvalidPasswordSymbol(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: formMessages.passwordInvalidSymbol })
    } else if (!PASSWORD_REGEX.test(value)) {
      ctx.addIssue({ code: z.ZodIssueCode.custom, message: formMessages.passwordStrength })
    }
  })
