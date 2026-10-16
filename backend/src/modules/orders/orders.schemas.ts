import { z } from "zod";

const couponCodeSchema = z.string().trim().min(1).max(40).transform((value) => value.toUpperCase());

export const createOrderSchema = z
  .object({
    packageCode: z.string().trim().min(1).max(80).optional(),
    packageId: z.string().trim().min(1).max(80).optional(),
    // So o codigo: preco, desconto e valor final sao sempre calculados no backend.
    // Normalizado aqui para a chave de idempotencia nao variar com caixa/espacos.
    couponCode: couponCodeSchema.optional()
  })
  .strict()
  .refine((value) => Boolean(value.packageCode ?? value.packageId), {
    message: "Package code is required"
  });

export type CreateOrderInput = z.infer<typeof createOrderSchema>;

export const couponPreviewSchema = z
  .object({
    packageCode: z.string().trim().min(1).max(80),
    couponCode: couponCodeSchema
  })
  .strict();

export const listOrdersQuerySchema = z
  .object({
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20)
  })
  .strict();

export type ListOrdersQuery = z.infer<typeof listOrdersQuerySchema>;
