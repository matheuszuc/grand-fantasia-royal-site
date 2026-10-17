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
    assert.deepEqual(tiers.map((tier) => tier.requiredUpTotal), [3000, 6000, 9000, 13000, 17000, 23000, 30000]);
    assert.deepEqual(tiers.map((tier) => tier.options[0]?.boxItemId), [62573, 62574, 62575, 62576, 62577, 62578, 62579]);
    assert.deepEqual(tiers.map((tier) => tier.options[0]?.contents.map(({ itemId, quantity }) => [itemId, quantity])), [
      [[62559, 1], [40189, 3], [41539, 5], [41540, 5], [40184, 5], [40687, 2], [40371, 3]],
      [[62730, 6], [40189, 3], [41539, 5], [41540, 5], [40184, 5], [40687, 3], [40371, 2]],
      [[40362, 50], [62731, 1], [62732, 6], [62733, 4], [41197, 100], [43852, 100], [41495, 6]],
      [[40362, 50], [62565, 1], [62734, 3], [62735, 1], [62582, 1], [62587, 1], [1009, 6], [42170, 150]],
      [[40362, 75], [62736, 6], [62737, 6], [62582, 2], [62587, 2], [42170, 200], [62739, 1]],
      [[40362, 100], [1958, 5], [60104, 1], [62582, 2], [62587, 2], [42170, 250], [1975, 1], [1976, 1]],
      [[62738, 1], [1005, 1], [1971, 1], [62569, 1]]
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
    assert.equal(rank7?.requiredUpTotal, 30000);
    assert.equal(rank7?.displayOrder, 7);
  } finally {
    env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = previousLimit;
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
  }
});
