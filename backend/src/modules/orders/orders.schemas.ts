import { z } from "zod";

export const createOrderSchema = z
  .object({
    packageCode: z.string().trim().min(1).max(80).optional(),
    packageId: z.string().trim().min(1).max(80).optional(),
    // CPF (11 digitos) ou CNPJ (14 digitos), somente numeros. Opcional; mantido para
    // compatibilidade retroativa (nao usado pela criacao de cobranca Pix do Inter).
    // NAO e persistido no banco (pendencia futura de LGPD).
    cpfCnpj: z
      .string()
      .regex(/^\d{11}$|^\d{14}$/)
      .optional()
  })
  .strict()
  .refine((value) => Boolean(value.packageCode ?? value.packageId), {
    message: "Package code is required"
  });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const listOrdersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
  .strict();

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;
