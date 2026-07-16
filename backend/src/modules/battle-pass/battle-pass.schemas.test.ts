import assert from "node:assert/strict";
import test from "node:test";

import { replaceBattlePassRewardsBodySchema } from "./battle-pass.schemas.js";

function buildRewards() {
  return Array.from({ length: 25 }, (_, index) => index + 1).flatMap((level) => [
    { level, track: "FREE", rewardType: "ITEM", itemId: 40362, quantity: 1 },
    { level, track: "PREMIUM", rewardType: "ITEM", itemId: 40362, quantity: 1 }
  ]);
}

test("aceita catalogo completo com 25 niveis em duas trilhas", () => {
  const parsed = replaceBattlePassRewardsBodySchema.parse({
    rewards: buildRewards(),
    confirmationCode: "confirm"
  });

  assert.equal(parsed.rewards.length, 50);
});

test("rejeita combinacoes duplicadas de nivel e trilha", () => {
  const rewards = buildRewards();
  const firstReward = rewards[0];
  assert.ok(firstReward);
  rewards[49] = { ...firstReward };

  assert.throws(() => replaceBattlePassRewardsBodySchema.parse({
    rewards,
    confirmationCode: "confirm"
  }));
});
