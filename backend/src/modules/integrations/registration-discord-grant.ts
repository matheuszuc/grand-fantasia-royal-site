import { createHmac, timingSafeEqual } from "node:crypto";

import { AppError } from "../../utils/safe-error.js";

const GRANT_TTL_MS = 30 * 60 * 1000;

// Chave derivada: o segredo do cliente Discord nao assina diretamente dados do site,
// mantendo separacao de dominio entre OAuth e esta autorizacao de cadastro.
function grantKey(secret: string) {
  return createHmac("sha256", secret).update("registration-discord-grant:key:v1").digest();
}

function sign(payload: string, secret: string) {
  return createHmac("sha256", grantKey(secret)).update(`registration-discord:${payload}`).digest("base64url");
}

function safeEqual(left: string, right: string) {
  const leftBuffer = Buffer.from(left);
  const rightBuffer = Buffer.from(right);
  return leftBuffer.length === rightBuffer.length && timingSafeEqual(leftBuffer, rightBuffer);
}

export function createRegistrationDiscordGrant(userId: string, secret: string, now = Date.now()) {
  const payload = Buffer.from(JSON.stringify({ userId, expiresAt: now + GRANT_TTL_MS })).toString("base64url");
  return `${payload}.${sign(payload, secret)}`;
}

export function verifyRegistrationDiscordGrant(
  grant: string | undefined,
  secret: string,
  now = Date.now()
) {
  const [payload, signature, ...extra] = grant?.split(".") ?? [];

  if (!payload || !signature || extra.length > 0 || !safeEqual(signature, sign(payload, secret))) {
    throw new AppError(401, "REGISTRATION_DISCORD_EXPIRED", "Etapa de cadastro expirada.");
  }

  try {
    const parsed = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as {
      userId?: unknown;
      expiresAt?: unknown;
    };

    if (
      typeof parsed.userId !== "string" ||
      typeof parsed.expiresAt !== "number" ||
      !Number.isSafeInteger(parsed.expiresAt) ||
      parsed.expiresAt <= now
    ) {
      throw new Error("invalid grant");
    }

    return { userId: parsed.userId, expiresAt: parsed.expiresAt };
  } catch {
    throw new AppError(401, "REGISTRATION_DISCORD_EXPIRED", "Etapa de cadastro expirada.");
  }
}
