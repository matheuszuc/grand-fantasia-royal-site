import { z } from "zod";

export const rewardTierParamsSchema = z
  .object({
    tierCode: z.string().trim().min(1).max(80)
  })
  .strict();

export const rewardScaleEmptyBodySchema = z.object({}).strict();

export const claimRewardTierBodySchema = z
  .object({
    optionKey: z.preprocess(
      (value) => typeof value === "string" ? value.trim().toUpperCase() : value,
      z.enum(["A", "B"]).optional()
    ),
    rewardOptionId: z.string().uuid().optional()
  })
  .strict();

export type RewardTierParams = z.infer<typeof rewardTierParamsSchema>;
export type ClaimRewardTierBody = z.infer<typeof claimRewardTierBodySchema>;
