export type SafeErrorCode =
  | "ACCOUNT_ALREADY_MIGRATED"
  | "BAD_REQUEST"
  | "UNAUTHORIZED"
  | "INVALID_CREDENTIALS"
  | "INVALID_EMAIL"
  | "EMAIL_NOT_VERIFIED"
  | "FORBIDDEN"
  | "FORBIDDEN_ORIGIN"
  | "CSRF_FAILED"
  | "NOT_FOUND"
  | "CONFLICT"
  | "RATE_LIMITED"
  | "UNSUPPORTED_MEDIA_TYPE"
  | "INVALID_OR_EXPIRED_TOKEN"
  | "SERVICE_UNAVAILABLE"
  | "INTERNAL_SERVER_ERROR"
  | "MIGRATION_DISABLED"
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

// reCAPTCHA rejection details captured from Google's siteverify response so
// callers can log them (score/action/error-codes) before re-throwing. The HTTP
// contract is unchanged: this is still an AppError with a safe code/message.
export type RecaptchaErrorDetails = {
  score: number | null;
  action: string | null;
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
