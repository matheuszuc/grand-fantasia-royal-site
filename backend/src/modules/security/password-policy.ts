import { z } from "zod";

export const PASSWORD_REGEX = /^(?=.*[a-z])(?=.*[A-Z])(?=.*\d)(?=.*[@!])[A-Za-z\d@!]{10,20}$/;

export const gfCompatiblePasswordSchema = z
  .string()
  .min(10, "A senha deve ter no mínimo 10 caracteres.")
  .max(20, "A senha deve ter no máximo 20 caracteres.")
  .regex(
    PASSWORD_REGEX,
    "A senha deve conter letra maiúscula, letra minúscula, número e @ ou !. Outros símbolos não são permitidos."
  );
