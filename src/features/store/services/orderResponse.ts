import { z } from 'zod'

// HTTP 2xx e tipos TypeScript nao garantem o formato recebido em runtime.
export const createOrderResponseSchema = z.object({
  reusedExistingCharge: z.boolean().optional(),
  order: z.object({
    id: z.string().min(1), orderNumber: z.string().min(1), status: z.string(),
    packageCode: z.string(), packageName: z.string(),
    amountCents: z.number().int().nonnegative(), currency: z.string().regex(/^[A-Z]{3}$/),
    rewardType: z.string(), rewardAmount: z.number().int().nonnegative(),
    originalAmountCents: z.number().int().positive().nullable().optional(),
    discountCents: z.number().int().nonnegative().optional(),
    expiresAt: z.string().nullable(), createdAt: z.string(),
  }),
  payment: z.object({
    id: z.string().min(1), status: z.string(), provider: z.string(),
    amountCents: z.number().int().nonnegative(), currency: z.string(), createdAt: z.string(),
  }),
  pix: z.object({
    status: z.string().nullable(), pixCopiaECola: z.string().nullable(),
    qrCodeImage: z.string().nullable(), expiresAt: z.string().nullable(),
    unavailableReason: z.string().nullable(),
  }),
})

export type CreateOrderResponse = z.infer<typeof createOrderResponseSchema>
export const invalidOrderMessage = 'Não foi possível exibir o pagamento. Confira seus pedidos antes de tentar novamente. Se precisar, contate o suporte.'
