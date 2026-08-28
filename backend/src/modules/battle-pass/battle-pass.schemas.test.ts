import assert from "node:assert/strict";
import test from "node:test";

import { replaceBattlePassRewardsBodySchema, updateBattlePassRewardBodySchema } from "./battle-pass.schemas.js";

test("alteracao individual exige codigo de confirmacao", () => {
  assert.equal(updateBattlePassRewardBodySchema.safeParse({ itemId: 1, quantity: 2 }).success, false);
  assert.equal(updateBattlePassRewardBodySchema.safeParse({ itemId: 1, quantity: 2, confirmationCode: "confirm" }).success, true);
});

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

test("rejeita nivel fora do intervalo do Passe", () => {
  const rewards = buildRewards();
  const firstReward = rewards[0];
  assert.ok(firstReward);
  rewards[0] = { ...firstReward, level: 26 };

  assert.throws(() => replaceBattlePassRewardsBodySchema.parse({
    rewards,
    confirmationCode: "confirm"
  }));
});

test("rejeita trilha invalida", () => {
  const rewards = buildRewards();
  const firstReward = rewards[0];
  assert.ok(firstReward);
  rewards[0] = { ...firstReward, track: "VIP" };

  assert.throws(() => replaceBattlePassRewardsBodySchema.parse({
    rewards,
    confirmationCode: "confirm"
  }));
});

test("rejeita item invalido", () => {
  const rewards = buildRewards();
  const firstReward = rewards[0];
  assert.ok(firstReward);
  rewards[0] = { ...firstReward, itemId: 0 };

  assert.throws(() => replaceBattlePassRewardsBodySchema.parse({
    rewards,
    confirmationCode: "confirm"
  }));
});

test("rejeita quantidade invalida", () => {
  const rewards = buildRewards();
  const firstReward = rewards[0];
  assert.ok(firstReward);
  rewards[0] = { ...firstReward, quantity: 0 };

  assert.throws(() => replaceBattlePassRewardsBodySchema.parse({
    rewards,
    confirmationCode: "confirm"
  }));
});
