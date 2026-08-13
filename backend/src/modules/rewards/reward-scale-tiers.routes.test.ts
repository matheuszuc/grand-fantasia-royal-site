import assert from "node:assert/strict";
import test from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";

test("GET /api/rewards/tiers/public reflete os required_up_total atualizados dos ranks 1-6", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  env.REWARD_SCALE_ENABLED = true;
  const previousLimit = env.REWARD_SCALE_VISIBLE_TIERS_LIMIT;
  env.REWARD_SCALE_VISIBLE_TIERS_LIMIT = 6;
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/api/rewards/tiers/public"
    });

    assert.equal(response.statusCode, 200);

    const body = response.json();
    const byCode = new Map(
      (body.tiers as Array<{ code: string; requiredUpTotal: number }>).map((tier) => [
        tier.code,
        tier.requiredUpTotal
      ])
    );

    assert.equal(byCode.get("rank_1"), 3000);
    assert.equal(byCode.get("rank_2"), 7000);
    assert.equal(byCode.get("rank_3"), 12000);
    assert.equal(byCode.get("rank_4"), 18000);
    assert.equal(byCode.get("rank_5"), 24000);
    assert.equal(byCode.get("rank_6"), 30000);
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
