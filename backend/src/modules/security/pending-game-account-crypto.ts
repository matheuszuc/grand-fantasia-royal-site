import { createCipheriv, createDecipheriv, createHash, randomBytes } from "node:crypto";

import { env, isDevelopment, isProduction } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";

// Chave efemera para NODE_ENV=test: um ambiente de homologacao rodando como "test"
// nunca cifra dados reais com uma chave publicada no codigo-fonte.
const ephemeralTestKey = randomBytes(32);

function encryptionKey() {
  if (!env.PENDING_GAME_ACCOUNT_ENCRYPTION_KEY) {
    if (isProduction) {
      throw new AppError(503, "PASSWORD_SYNC_FAILED", "Cadastro temporariamente indisponivel.");
    }
    if (!isDevelopment) return ephemeralTestKey;
    return createHash("sha256").update("site-universe-pending-game-account-dev-only").digest();
  }

  const key = Buffer.from(env.PENDING_GAME_ACCOUNT_ENCRYPTION_KEY, "base64");
  if (key.length !== 32) {
    throw new AppError(503, "PASSWORD_SYNC_FAILED", "Cadastro temporariamente indisponivel.");
  }
  return key;
}

export function encryptPendingGamePasswordHash(passwordHash: string) {
  const iv = randomBytes(12);
  const cipher = createCipheriv("aes-256-gcm", encryptionKey(), iv);
  const encrypted = Buffer.concat([cipher.update(passwordHash, "utf8"), cipher.final()]);
  const tag = cipher.getAuthTag();
  return ["v1", iv.toString("base64url"), tag.toString("base64url"), encrypted.toString("base64url")].join(":");
}

// Mesmo envelope AES-256-GCM, reaproveitado para payloads JSON sensiveis em
// repouso (ver recaptcha-fallback.service.ts).
export function encryptSensitiveJson(value: unknown) {
  return encryptPendingGamePasswordHash(JSON.stringify(value));
}

export function decryptSensitiveJson<T>(value: string): T {
  return JSON.parse(decryptPendingGamePasswordHash(value)) as T;
}

export function decryptPendingGamePasswordHash(value: string) {
  const [version, ivValue, tagValue, encryptedValue] = value.split(":");
  if (version !== "v1" || !ivValue || !tagValue || !encryptedValue) {
    throw new AppError(503, "PASSWORD_SYNC_FAILED", "Cadastro temporariamente indisponivel.");
  }

  try {
    const decipher = createDecipheriv("aes-256-gcm", encryptionKey(), Buffer.from(ivValue, "base64url"));
    decipher.setAuthTag(Buffer.from(tagValue, "base64url"));
    return Buffer.concat([
      decipher.update(Buffer.from(encryptedValue, "base64url")),
      decipher.final()
    ]).toString("utf8");
  } catch {
    throw new AppError(503, "PASSWORD_SYNC_FAILED", "Cadastro temporariamente indisponivel.");
  }
}
