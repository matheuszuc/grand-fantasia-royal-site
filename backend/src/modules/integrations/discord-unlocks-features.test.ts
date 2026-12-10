import assert from "node:assert/strict";
import test from "node:test";

import { hasDailyLoginDiscordRequirement } from "../daily-login/daily-login.logic.js";

test("the Discord id persisted by either link flow immediately unlocks the Daily Login", () => {
  const linkedDiscordId = "123456789012345678";
  assert.equal(hasDailyLoginDiscordRequirement(linkedDiscordId), true);
});

test("the Daily Login remains blocked while Discord is absent", () => {
  assert.equal(hasDailyLoginDiscordRequirement(null), false);
});
