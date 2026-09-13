import assert from "node:assert/strict";
import test from "node:test";

import { calculateDailyRisk } from "./security-risk.js";

test("score diario cobre low, medium, high e critical com regras deterministicas", () => {
  assert.deepEqual(calculateDailyRisk({}), { level: "low", score: 0, factors: [] });
  assert.equal(calculateDailyRisk({ REPEATED_IP_FAILURES: 1, RATE_LIMIT_TRIGGERED: 1 }).level, "medium");
  assert.equal(calculateDailyRisk({ REPEATED_IP_FAILURES: 1, MULTI_ACCOUNT_IP: 1 }).level, "high");
  const critical = calculateDailyRisk({
    REPEATED_IP_FAILURES: 1,
    MULTI_ACCOUNT_IP: 1,
    MULTI_IP_ACCOUNT: 1,
    RATE_LIMIT_TRIGGERED: 1
  });
  assert.equal(critical.level, "critical");
  assert.equal(critical.score, 75);
  assert.ok(critical.score <= 100);
});
