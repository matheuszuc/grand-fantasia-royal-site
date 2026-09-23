import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";

import { AppError } from "../../utils/safe-error.js";

const STATE_TTL_MS = 10 * 60 * 1000;

function digest(value: string) {
  return createHmac("sha256", "discord-oauth-state-value").update(value).digest("base64url");
}

function sign(value: string, secret: string) {
  const key = createHmac("sha256", secret).update("discord-oauth-state:key:v1").digest();
  return createHmac("sha256", key).update(value).digest("base64url");
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);

  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export type OauthReturnTarget = "integrations" | "daily-login" | "battle-pass" | "register";

export function createOauthState(
  userId: string,
  secret: string,
  returnTo: OauthReturnTarget = "integrations",
  now = Date.now()
) {
  const state = randomBytes(32).toString("base64url");
  const payload = `${userId}.${now + STATE_TTL_MS}.${returnTo}.${digest(state)}`;

  return {
    state,
    cookieValue: `${payload}.${sign(payload, secret)}`
  };
}

export function verifyOauthState(input: {
  cookieValue?: string;
  state?: string;
  userId: string;
  secret: string;
  now?: number;
}) {
  const parts = input.cookieValue?.split(".") ?? [];
  const [cookieUserId, expiresAtValue, returnTo, stateDigest, signature] = parts;
  const expiresAt = Number(expiresAtValue);

  if (
    parts.length !== 5 ||
    !input.state ||
    !cookieUserId ||
    !expiresAtValue ||
    (returnTo !== "integrations" && returnTo !== "daily-login" && returnTo !== "battle-pass" && returnTo !== "register") ||
    !stateDigest ||
    !signature ||
    cookieUserId !== input.userId ||
    !Number.isSafeInteger(expiresAt) ||
    expiresAt <= (input.now ?? Date.now())
  ) {
    throw new AppError(400, "DISCORD_OAUTH_INVALID_STATE", "Estado OAuth invalido ou expirado.");
  }

  const payload = `${cookieUserId}.${expiresAtValue}.${returnTo}.${stateDigest}`;

  if (!safeEqual(signature, sign(payload, input.secret)) || !safeEqual(stateDigest, digest(input.state))) {
    throw new AppError(400, "DISCORD_OAUTH_INVALID_STATE", "Estado OAuth invalido ou expirado.");
  }

  return returnTo;
}
