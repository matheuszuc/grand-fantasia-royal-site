import { z } from "zod";

export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@!])[A-Za-z\d@!]{10,20}$/;

export function validatePasswordPolicy(password: string) {
  return PASSWORD_REGEX.test(password);
}

export const passwordPolicyErrorMessage =
  "A senha deve conter letra maiuscula, letra minuscula, numero e @ ou !. Outros simbolos nao sao permitidos.";

export const gfCompatiblePasswordSchema = z
  .string()
  .refine((password) => validatePasswordPolicy(password), passwordPolicyErrorMessage);
