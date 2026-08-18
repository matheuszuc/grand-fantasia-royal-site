import { z } from "zod";

export const dailyLoginClaimParamsSchema = z
  .object({
    day: z.coerce.number().int().min(1).max(30)
  })
  .strict();

export const dailyLoginEmptyBodySchema = z.object({}).strict();

export type DailyLoginClaimParams = z.infer<typeof dailyLoginClaimParamsSchema>;
