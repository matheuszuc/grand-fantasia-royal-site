import { z } from "zod";

export const rewardTierParamsSchema = z.object({
  tierCode: z.string().trim().min(1).max(80)
});

export const claimRewardTierBodySchema = z
  .object({
    rewardOptionId: z.string().uuid().optional()
  })
  .strict();

export type RewardTierParams = z.infer<typeof rewardTierParamsSchema>;
export type ClaimRewardTierBody = z.infer<typeof claimRewardTierBodySchema>;
