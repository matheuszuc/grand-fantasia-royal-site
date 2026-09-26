export type SafeErrorCode =
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "INVALID_CREDENTIALS"
  | "INVALID_EMAIL"
  | "EMAIL_NOT_VERIFIED"
  | "FORBIDDEN"
  | "FORBIDDEN_ORIGIN"
  | "GAME_ACCOUNT_NOT_LINKED"
  | "GAME_ACCOUNT_NOT_FOUND"
  | "MANUAL_PURCHASE_ACCOUNT_INACTIVE"
  | "MANUAL_PURCHASE_REFERENCE_CONFLICT"
  | "MANUAL_PURCHASE_INCOMPLETE"
  | "MANUAL_AUDIT_MISSING"
  | "MANUAL_PURCHASE_CONFIRMATION_MISMATCH"
  | "CURRENT_PASSWORD_INVALID"
  | "PASSWORD_SYNC_FAILED"
  | "PASSWORD_UPDATE_CONFLICT"
  | "PASSWORD_FORMAT_INVALID"
  | "PASSWORD_CONFIRMATION_MISMATCH"
  | "CSRF_FAILED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "EMAIL_ALREADY_EXISTS"
  | "GAME_LOGIN_PENDING"
  | "GAME_LOGIN_LINKED"
  | "PENDING_VERIFICATION"
  | "PENDING_WITHOUT_VALID_TOKEN"
  | "EMAIL_DELIVERY_FAILED_AFTER_CREATE"
  | "EMAIL_ALREADY_VERIFIED"
  | "DAILY_LOGIN_ALREADY_CLAIMED"
  | "DAILY_LOGIN_REWARD_NOT_CONFIGURED"
  | "DAILY_LOGIN_REWARD_LOCKED"
  | "DAILY_LOGIN_SEASON_NOT_FOUND"
  | "BATTLE_PASS_ALREADY_CLAIMED"
  | "BATTLE_PASS_CATALOG_INCOMPLETE"
  | "BATTLE_PASS_CATALOG_NOT_INITIALIZED"
  | "BATTLE_PASS_REWARD_HAS_CLAIMS"
  | "BATTLE_PASS_REWARD_NOT_FOUND"
  | "BATTLE_PASS_REWARD_NOT_CONFIGURED"
  | "BATTLE_PASS_SEASON_CONFLICT"
  | "BATTLE_PASS_SEASON_NOT_FOUND"
  | "BATTLE_PASS_UNAVAILABLE"
  | "BATTLE_PASS_NOT_STARTED"
  | "BATTLE_PASS_PREMIUM_REQUIRED"
  | "BATTLE_PASS_REWARD_LOCKED"
  | "BATTLE_PASS_PREMIUM_ORDER_UNAVAILABLE"
  | "BATTLE_PASS_PREMIUM_DISABLED"
  | "BATTLE_PASS_PREMIUM_ALREADY_ACTIVE"
  | "BATTLE_PASS_PREMIUM_PAYMENT_HELD"
  | "BATTLE_PASS_PREMIUM_PAYMENT_CHECK_UNAVAILABLE"
  | "DISCORD_NOT_LINKED"
  | "DISCORD_ALREADY_LINKED"
  | "DISCORD_RECONNECT_MISMATCH"
  | "DISCORD_OAUTH_INVALID_STATE"
  | "DISCORD_OAUTH_FAILED"
  | "DISCORD_OAUTH_NOT_CONFIGURED"
  | "REGISTRATION_DISCORD_EXPIRED"
  | "RATE_LIMITED"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "INVALID_OR_EXPIRED_TOKEN"
  | "SERVICE_UNAVAILABLE"
  | "PAYMENT_PROVIDER_UNAVAILABLE"
  | "PIX_STATUS_UNAVAILABLE"
  | "PIX_UNAVAILABLE"
  | "WOOVI_NOT_CONFIGURED"
  | "WOOVI_TIMEOUT"
  | "WOOVI_CHARGE_CREATION_FAILED"
  | "WOOVI_CHARGE_NOT_FOUND"
  | "WOOVI_WEBHOOK_INVALID"
  | "WOOVI_RATE_LIMITED"
  | "INTERNAL_SERVER_ERROR"
  | "RECAPTCHA_REQUIRED"
  | "RECAPTCHA_FAILED"
  | "RECAPTCHA_LOW_SCORE"
  | "RECAPTCHA_SERVICE_UNAVAILABLE";

export class AppError extends Error {
  constructor(
    public readonly statusCode: number,
    public readonly code: SafeErrorCode,
    message: string
  ) {
    super(message);
    this.name = "AppError";
  }
}

// reCAPTCHA v2 rejection details captured from Google's siteverify response so
// callers can log them (action/error-codes) before re-throwing. The HTTP
// contract is unchanged: this is still an AppError with a safe code/message.
export type RecaptchaErrorDetails = {
  reasonCode: string;
  action: string;
  hostnameValid?: boolean;
  errorCodes: string[];
};

export class RecaptchaError extends AppError {
  constructor(
    statusCode: number,
    code: SafeErrorCode,
    message: string,
    public readonly details: RecaptchaErrorDetails
  ) {
    super(statusCode, code, message);
    this.name = "RecaptchaError";
  }
}

export function safeError(code: SafeErrorCode, message: string) {
  return {
    error: {
      code,
      message
    }
  };
}
