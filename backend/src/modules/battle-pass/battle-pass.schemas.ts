import { z } from "zod";

import {
  BATTLE_PASS_REWARD_TYPE_ITEM,
  BATTLE_PASS_TOTAL_LEVELS,
  BATTLE_PASS_TRACKS
} from "./battle-pass.logic.js";

export const battlePassRewardInputSchema = z
  .object({
    level: z.number().int().min(1).max(BATTLE_PASS_TOTAL_LEVELS),
    track: z.enum(BATTLE_PASS_TRACKS),
    rewardType: z.literal(BATTLE_PASS_REWARD_TYPE_ITEM),
    itemId: z.number().int().positive(),
    quantity: z.number().int().positive()
  })
  .strict();

export const replaceBattlePassRewardsBodySchema = z
  .object({
    rewards: z.array(battlePassRewardInputSchema).length(BATTLE_PASS_TOTAL_LEVELS * BATTLE_PASS_TRACKS.length),
    confirmationCode: z.string().min(1)
  })
  .strict()
  .superRefine((value, context) => {
    const seen = new Set<string>();

    for (const reward of value.rewards) {
      const key = `${reward.level}:${reward.track}`;
      if (seen.has(key)) {
        context.addIssue({
          code: "custom",
          message: `Recompensa duplicada para nivel ${reward.level} e trilha ${reward.track}.`,
          path: ["rewards"]
        });
      }
      seen.add(key);
    }
  });

export type ReplaceBattlePassRewardsBody = z.infer<typeof replaceBattlePassRewardsBodySchema>;

export const battlePassEmptyBodySchema = z.object({}).strict();

export const battlePassClaimBodySchema = z
  .object({
    level: z.number().int().min(1).max(BATTLE_PASS_TOTAL_LEVELS),
    track: z.enum(BATTLE_PASS_TRACKS)
  })
  .strict();

export type BattlePassClaimBody = z.infer<typeof battlePassClaimBodySchema>;
