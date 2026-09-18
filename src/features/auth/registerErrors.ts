import type { Translations } from '../../i18n'
import { ApiError } from '../../services/api'

type RegisterErrors = Translations['register']['errors']
type RegisterErrorKey = keyof RegisterErrors

export const REGISTER_ERROR_MAP: Record<string, RegisterErrorKey> = {
  BAD_REQUEST: 'invalidData',
  PASSWORD_FORMAT_INVALID: 'invalidData',
  PASSWORD_CONFIRMATION_MISMATCH: 'invalidData',
  INVALID_EMAIL: 'invalidData',
  EMAIL_ALREADY_EXISTS: 'emailAlreadyExists',
  GAME_LOGIN_PENDING: 'gameLoginPending',
  GAME_LOGIN_LINKED: 'gameLoginLinked',
  PENDING_VERIFICATION: 'pendingVerification',
  PENDING_WITHOUT_VALID_TOKEN: 'pendingVerification',
  EMAIL_DELIVERY_FAILED_AFTER_CREATE: 'emailDeliveryFailed',
  EMAIL_NOT_VERIFIED: 'verificationRequired',
  INVALID_OR_EXPIRED_TOKEN: 'invalidOrExpiredToken',
  EMAIL_ALREADY_VERIFIED: 'emailAlreadyVerified',
  RATE_LIMITED: 'rateLimit',
  RECAPTCHA_REQUIRED: 'recaptcha',
  RECAPTCHA_FAILED: 'recaptchaExpired',
  RECAPTCHA_LOW_SCORE: 'recaptcha',
  RECAPTCHA_SERVICE_UNAVAILABLE: 'recaptchaUnavailable',
  RECAPTCHA_EXECUTION_FAILED: 'recaptchaExecutionFailed',
  CONFLICT: 'generic',
}

export function getLocalizedRegisterErrorCode(code: string, messages: RegisterErrors) {
  return messages[REGISTER_ERROR_MAP[code] ?? 'unknown']
}

export function getLocalizedRegisterError(error: unknown, messages: RegisterErrors) {
  if (!(error instanceof ApiError)) return messages.unknown
  return error.code ? getLocalizedRegisterErrorCode(error.code, messages) : messages.unknown
}

export function getLocalizedVerificationError(error: unknown, messages: RegisterErrors) {
  return getLocalizedRegisterError(error, messages)
}
