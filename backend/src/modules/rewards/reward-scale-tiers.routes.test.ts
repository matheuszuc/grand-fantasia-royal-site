import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";

test("GET /api/rewards/tiers/public expoe os sete ranks definitivos", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  env.REWARD_SCALE_ENABLED = true;
  const previousLimit = env.REWARD_SCALE_VISIBLE_TIERS_LIMIT;
  env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = 7;
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/api/rewards/tiers/public"
    });

    assert.equal(response.statusCode, 200);

    const body = response.json();
    const tiers = body.tiers as Array<{
      code: string;
      requiredUpTotal: number;
      options: Array<{ boxItemId: number; contents: Array<{ itemId: number; quantity: number }> }>;
    }>;
    assert.equal(tiers.length, 7);
    assert.deepEqual(tiers.map((tier) => tier.requiredUpTotal), [1000, 3000, 7000, 12000, 20000, 30000, 40000]);
    assert.deepEqual(tiers.map((tier) => tier.options[0]?.boxItemId), [60117, 60118, 60119, 60120, 60121, 60122, 62572]);
    assert.deepEqual(tiers.map((tier) => tier.options[0]?.contents.map(({ itemId, quantity }) => [itemId, quantity])), [
      [[62559, 1], [40185, 5], [40371, 5], [40189, 5], [62560, 1], [40362, 30]],
      [[1009, 2], [62561, 1], [62562, 3], [43968, 1], [41196, 75], [60125, 5]],
      [[62563, 1], [62564, 5], [62565, 1], [41539, 10], [41540, 10], [40362, 35]],
      [[62566, 6], [62567, 6], [62585, 1], [62580, 4], [1009, 2], [60125, 7]],
      [[62568, 1], [60125, 8], [60124, 1], [62586, 4], [1009, 2], [40362, 40]],
      [[62569, 1], [62183, 1], [1329, 1], [1330, 1], [60104, 1], [60125, 10], [40362, 45]],
      [[62570, 1], [1005, 1], [40362, 50]]
    ]);
  } finally {
    env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = previousLimit;
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
  }
});

test("GET /api/rewards/tiers/public nao expoe o Rank 7 enquanto REWARD_SCALE_VISIBLE_TIERS_LIMIT=3", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  env.REWARD_SCALE_ENABLED = true;
  const previousLimit = env.REWARD_SCALE_VISIBLE_TIERS_LIMIT;
  env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = 3;
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/api/rewards/tiers/public"
    });

    assert.equal(response.statusCode, 200);

    const body = response.json();
    const codes = (body.tiers as Array<{ code: string }>).map((tier) => tier.code);

    assert.equal(codes.length, 3);
    assert.deepEqual(codes, ["rank_1", "rank_2", "rank_3"]);
    assert.ok(!codes.includes("rank_7"));
  } finally {
    env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = previousLimit;
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
  }
});

test("GET /api/rewards/tiers/public passa a expor o Rank 7 quando REWARD_SCALE_VISIBLE_TIERS_LIMIT sobe para 7", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  env.REWARD_SCALE_ENABLED = true;
  const previousLimit = env.REWARD_SCALE_VISIBLE_TIERS_LIMIT;
  env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = 7;
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/api/rewards/tiers/public"
    });

    assert.equal(response.statusCode, 200);

    const body = response.json();
    const tiers = body.tiers as Array<{ code: string; requiredUpTotal: number; displayOrder: number }>;

    assert.equal(tiers.length, 7);
    const rank7 = tiers.find((tier) => tier.code === "rank_7");

    assert.ok(rank7);
    assert.equal(rank7?.requiredUpTotal, 40000);
    assert.equal(rank7?.displayOrder, 7);
  } finally {
    env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = previousLimit;
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
  }
});
