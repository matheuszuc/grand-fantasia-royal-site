import assert from "node:assert/strict";
import test from "node:test";

import { hasBattlePassDiscordRequirement } from "../battle-pass/battle-pass.logic.js";
import { hasDailyLoginDiscordRequirement } from "../daily-login/daily-login.logic.js";

test("the Discord id persisted by either link flow immediately unlocks both features", () => {
  const linkedDiscordId = "123456789012345678";
  assert.equal(hasDailyLoginDiscordRequirement(linkedDiscordId), true);
  assert.equal(hasBattlePassDiscordRequirement(linkedDiscordId), true);
});

test("both features remain blocked while Discord is absent", () => {
  assert.equal(hasDailyLoginDiscordRequirement(null), false);
  assert.equal(hasBattlePassDiscordRequirement(null), false);
});
