export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@!])[A-Za-z\d@!]{10,64}$/

export function getPasswordRuleStatus(value: string) {
  return {
    minLength: value.length >= 10 && value.length <= 64,
    uppercase: /[A-Z]/.test(value),
    lowercase: /[a-z]/.test(value),
    number: /\d/.test(value),
    special: /[@!]/.test(value) && /^[A-Za-z\d@!]+$/.test(value),
  }
}
