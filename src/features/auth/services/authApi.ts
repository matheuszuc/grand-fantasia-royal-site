import { apiRequest } from '../../../services/api'
import { formMessages } from '../../../utils/formMessages'
import type { Language } from '../../../i18n'
import type {
  AuthApiResult,
  AuthChallenge,
  AuthUser,
  ForgotPasswordFormValues,
  LoginFormValues,
  RecaptchaFallbackPurpose,
  RegisterFormValues,
  ResetPasswordFormValues,
} from '../types/authTypes'

type AuthUserResponse = {
  user: AuthUser
}

export type RegisterSuccessResponse = AuthUserResponse & {
  discordRegistrationRequired: boolean
}

export type PendingVerificationResponse = {
  pendingVerification: true
  code: 'PENDING_VERIFICATION' | 'PENDING_WITHOUT_VALID_TOKEN'
  retryAfterSeconds: number
}

// Login/register can either complete (returning the user) or, when reCAPTCHA
// lands in the intermediate band, return a challenge to be finished via
// submitRecaptchaFallback. The two shapes are discriminated by isChallenge().
type ChallengeResponse = {
  challenge: AuthChallenge
}

export type LoginOutcome = AuthUserResponse | ChallengeResponse
export type RegisterOutcome = RegisterSuccessResponse | ChallengeResponse | PendingVerificationResponse

export function isChallenge(
  outcome: LoginOutcome | RegisterOutcome,
): outcome is ChallengeResponse {
  return 'challenge' in outcome
}

export function isPendingVerification(
  outcome: RegisterOutcome,
): outcome is PendingVerificationResponse {
  return 'pendingVerification' in outcome
}

type SuccessResponse = {
  discordRegistrationRequired?: boolean
  success: true
  code?: string
  message: string
  retryAfterSeconds?: number
}

type CsrfResponse = {
  csrfToken: string
}

function toResult(response: SuccessResponse, fallbackMessage: string): AuthApiResult {
  return {
    ok: true,
    discordRegistrationRequired: response.discordRegistrationRequired,
    code: response.code,
    message: response.message || fallbackMessage,
    retryAfterSeconds: response.retryAfterSeconds,
  }
}

export const authApi = {
  async login(payload: LoginFormValues): Promise<LoginOutcome> {
    return apiRequest<LoginOutcome>('/auth/login', {
      method: 'POST',
      body: {
        email: payload.email,
        password: payload.password,
        recaptchaToken: payload.recaptchaToken,
        rememberMe: payload.rememberMe,
      },
    })
  },

  async register(payload: RegisterFormValues, lang?: Language): Promise<RegisterOutcome> {
    return apiRequest<RegisterOutcome>('/auth/register', {
      method: 'POST',
      body: {
        name: payload.username,
        email: payload.email,
        password: payload.password,
        termsAccepted: payload.terms,
        recaptchaToken: payload.recaptchaToken,
        invitationCode: payload.invitationCode || undefined,
        lang,
      },
    })
  },

  async completeRegisterFallback(
    challengeToken: string,
    code: string,
    password: string,
  ) {
    return apiRequest<PendingVerificationResponse>('/auth/recaptcha-fallback', {
      method: 'POST',
      body: { challengeToken, code, purpose: 'register', password },
    })
  },

  // Completes a login or register held behind an intermediate-score reCAPTCHA
  // challenge, by submitting the e-mailed 6-digit code.
  async submitRecaptchaFallback(
    challengeToken: string,
    code: string,
    purpose: RecaptchaFallbackPurpose,
    password?: string,
  ) {
    const response = await apiRequest<AuthUserResponse>('/auth/recaptcha-fallback', {
      method: 'POST',
      body: { challengeToken, code, purpose, password },
    })

    return response.user
  },

  async me() {
    const response = await apiRequest<AuthUserResponse>('/auth/me')
    return response.user
  },

  async getCsrfToken() {
    const response = await apiRequest<CsrfResponse>('/auth/csrf', { method: 'POST' })
    return response.csrfToken
  },

  async logout() {
    const csrfToken = await this.getCsrfToken()

    await apiRequest<{ success: true }>('/auth/logout', {
      method: 'POST',
      headers: {
        'X-CSRF-Token': csrfToken,
      },
    })
  },

  async resendVerification(email: string, lang?: Language) {
    const response = await apiRequest<SuccessResponse>('/auth/resend-verification-email', {
      method: 'POST',
      body: { email, lang },
    })

    return toResult(response, formMessages.resendVerification)
  },

  async verifyEmail(token: string) {
    const response = await apiRequest<SuccessResponse>('/auth/verify-email', {
      body: { token },
      method: 'POST',
    })

    return toResult(response, 'E-mail verificado com sucesso.')
  },

  async verifyEmailCode(email: string, code: string) {
    const response = await apiRequest<SuccessResponse>('/auth/verify-email-code', {
      method: 'POST',
      body: { email, code },
    })

    return toResult(response, 'E-mail confirmado com sucesso.')
  },

  async forgotPassword(email: string, lang: Language, recaptchaToken?: string) {
    const response = await apiRequest<SuccessResponse>('/auth/forgot-password', {
      method: 'POST',
      body: { email, lang, recaptchaToken },
    })

    return toResult(response, formMessages.forgotPassword)
  },

  async resetPassword(token: string, password: string) {
    const response = await apiRequest<SuccessResponse>('/auth/reset-password', {
      method: 'POST',
      body: { token, password },
    })

    return toResult(response, 'Senha redefinida com sucesso.')
  },

}

export async function loginUser(payload: LoginFormValues): Promise<AuthApiResult> {
  await authApi.login(payload)
  return {
    ok: true,
    message: 'Login realizado com sucesso.',
  }
}

export async function registerUser(payload: RegisterFormValues): Promise<AuthApiResult> {
  await authApi.register(payload)
  return {
    ok: true,
    message: 'Cadastro recebido. Verifique seu e-mail para continuar.',
  }
}

export async function resendVerificationEmail(email?: string): Promise<AuthApiResult> {
  if (!email) {
    return {
      ok: false,
      message: 'Informe o e-mail para reenviar a verificação.',
    }
  }

  return authApi.resendVerification(email)
}

export async function requestPasswordReset(
  payload: ForgotPasswordFormValues,
  lang: Language,
  recaptchaToken?: string,
): Promise<AuthApiResult> {
  return authApi.forgotPassword(payload.email, lang, recaptchaToken)
}

export async function resetPassword(
  payload: ResetPasswordFormValues,
  token?: string | null,
): Promise<AuthApiResult> {
  if (!token) {
    return {
      ok: false,
      message: 'Token inválido ou expirado.',
    }
  }

  return authApi.resetPassword(token, payload.password)
}
