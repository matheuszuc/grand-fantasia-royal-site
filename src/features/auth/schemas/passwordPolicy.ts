export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@!])[A-Za-z\d@!]{10,20}$/

export const passwordPolicyMessage =
  'A senha deve ter entre 10 e 20 caracteres, com letra maiuscula, letra minuscula, numero e @ ou !. Outros simbolos nao sao permitidos.'

export function getPasswordRuleStatus(value: string) {
  return {
    withinLength: value.length >= 10 && value.length <= 20,
    uppercase: /[A-Z]/.test(value),
    lowercase: /[a-z]/.test(value),
    number: /\d/.test(value),
    special: /[@!]/.test(value) && /^[A-Za-z\d@!]+$/.test(value),
  }
}
