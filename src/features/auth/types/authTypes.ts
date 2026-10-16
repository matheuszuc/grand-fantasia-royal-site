import type { z } from 'zod'
import type { forgotPasswordSchema } from '../schemas/forgotPasswordSchema'
import type { loginSchema } from '../schemas/loginSchema'
import type { registerSchema } from '../schemas/registerSchema'
import type { resetPasswordSchema } from '../schemas/resetPasswordSchema'

export type LoginFormValues = z.infer<typeof loginSchema>
export type RegisterFormValues = z.infer<typeof registerSchema>
export type ForgotPasswordFormValues = z.infer<typeof forgotPasswordSchema>
export type ResetPasswordFormValues = z.infer<typeof resetPasswordSchema>

export type AuthApiResult = {
  discordRegistrationRequired?: boolean
  code?: string
  retryAfterSeconds?: number
  ok: boolean
  message: string
}

export type AuthUser = {
  id: string
  name: string
  email: string
  role: 'USER' | 'ADMIN'
  status: string
  emailVerified: boolean
  avatarKey?: string | null
}

// Purposes supported by the reCAPTCHA e-mail fallback.
export type RecaptchaFallbackPurpose = 'login' | 'register'

// Returned by login()/register() when the reCAPTCHA score is intermediate: the
// action is held until the e-mailed code is submitted. challengeToken is opaque
// (the backend stores only its hash); maskedEmail is safe to display.
export type AuthChallenge = {
  challengeToken: string
  purpose: RecaptchaFallbackPurpose
  expiresAt: string
  maskedEmail: string
}
