import assert from "node:assert/strict";
import test from "node:test";

import { AppError } from "../../utils/safe-error.js";
import {
  createRegistrationDiscordGrant,
  verifyRegistrationDiscordGrant
} from "./registration-discord-grant.js";

const secret = "discord-client-secret-for-tests";
const now = Date.parse("2026-08-14T12:00:00Z");

test("registration Discord grant is opaque, signed and tied to the new user", () => {
  const grant = createRegistrationDiscordGrant("user-new", secret, now);
  assert.equal(grant.includes("user-new"), false);
  assert.deepEqual(verifyRegistrationDiscordGrant(grant, secret, now + 1), {
    userId: "user-new",
    expiresAt: now + 30 * 60 * 1000
  });
});

test("registration Discord grant rejects tampering and expiration", () => {
  const grant = createRegistrationDiscordGrant("user-new", secret, now);

  for (const candidate of [`${grant}x`, grant.replace(/.$/, "x")]) {
    assert.throws(
      () => verifyRegistrationDiscordGrant(candidate, secret, now + 1),
      (error) => error instanceof AppError && error.code === "REGISTRATION_DISCORD_EXPIRED"
    );
  }

  assert.throws(
    () => verifyRegistrationDiscordGrant(grant, secret, now + 30 * 60 * 1000),
    (error) => error instanceof AppError && error.code === "REGISTRATION_DISCORD_EXPIRED"
  );
});
