// Mirrors backend/src/modules/security/password-policy.ts (backend is the source of truth).
export const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d@!]{8,20}$/

export function getPasswordRuleStatus(value: string) {
  return {
    minLength: value.length >= 8 && value.length <= 20,
    letter: /[A-Za-z]/.test(value),
    number: /\d/.test(value),
    allowedSymbols: /^[A-Za-z\d@!]*$/.test(value),
  }
}
