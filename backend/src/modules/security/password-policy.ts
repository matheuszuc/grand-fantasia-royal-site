import { z } from "zod";

// GF-compatible policy: 8-20 characters, at least one letter and one number.
// Symbols are optional, but the game client only accepts @ and !, so no other
// symbol is allowed. Login never validates format (legacy passwords keep working).
export const PASSWORD_MIN_LENGTH = 8;
export const PASSWORD_MAX_LENGTH = 20;
export const PASSWORD_REGEX = /^(?=.*[A-Za-z])(?=.*\d)[A-Za-z\d@!]{8,20}$/;

export function validatePasswordPolicy(password: string) {
  return PASSWORD_REGEX.test(password);
}

export const passwordPolicyErrorMessage =
  "A senha deve ter entre 8 e 20 caracteres, com pelo menos uma letra e um numero. Simbolo e opcional (apenas @ ou !).";

export const gfCompatiblePasswordSchema = z
  .string()
  .refine((password) => validatePasswordPolicy(password), passwordPolicyErrorMessage);
