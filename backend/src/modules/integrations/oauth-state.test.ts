import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "../../utils/safe-error.js";
import { createOauthState, verifyOauthState } from "./oauth-state.js";

const userId = "6b931f7b-8c54-4781-81b7-27edac197f1a";
const secret = "test-discord-client-secret";
const now = Date.parse("2026-07-15T12:00:00.000Z");

test("OAuth state accepts the original state, user and return target", () => {
  const generated = createOauthState(userId, secret, "daily-login", now);

  assert.equal(
    verifyOauthState({ ...generated, userId, secret, cookieValue: generated.cookieValue, now }),
    "daily-login"
  );
});

test("OAuth state rejects tampering, another user and expiration", () => {
  const generated = createOauthState(userId, secret, "integrations", now);
  const attempts = [
    { state: `${generated.state}x`, userId, now },
    { state: generated.state, userId: "9785ebec-3265-4d30-ae2d-d38e36a146bd", now },
    { state: generated.state, userId, now: now + 11 * 60 * 1000 }
  ];

  for (const attempt of attempts) {
    assert.throws(
      () => verifyOauthState({ cookieValue: generated.cookieValue, secret, ...attempt }),
      (error) => error instanceof AppError && error.code === "DISCORD_OAUTH_INVALID_STATE"
    );
  }
});
