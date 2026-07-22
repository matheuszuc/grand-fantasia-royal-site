import { z } from "zod";

export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@!])[A-Za-z\d@!]{10,64}$/;

export const gfCompatiblePasswordSchema = z
  .string()
  .min(10, "A senha deve ter no mínimo 10 caracteres.")
  .max(64, "A senha deve ter no máximo 64 caracteres.")
  .regex(
    PASSWORD_REGEX,
    "A senha deve conter letra maiúscula, letra minúscula, número e @ ou !. Outros símbolos não são permitidos."
  );
