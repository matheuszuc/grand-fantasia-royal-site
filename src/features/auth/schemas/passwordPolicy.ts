import { z } from 'zod'
import { formMessages } from '../../../utils/formMessages'

// Simbolo e opcional; quando usado, so @ e ! sao aceitos (mesma regra do backend).
export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)[A-Za-z\d@!]{10,20}$/

export function hasInvalidPasswordSymbol(value: string) {
  return /[^A-Za-z\d@!]/.test(value)
}

export function getPasswordRuleStatus(value: string) {
  return {
    minLength: value.length >= 10 && value.length <= 20,
    uppercase: /[A-Z]/.test(value),
    lowercase: /[a-z]/.test(value),
    number: /\d/.test(value),
    invalidSymbol: hasInvalidPasswordSymbol(value),
  }
}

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
