import { createHash, createHmac, randomBytes } from "node:crypto";
import { env, isProduction } from "../../config/env.js";

const privacyHashKey = env.SECURITY_EVENT_HMAC_KEY || randomBytes(32);

// Codigos curtos (6-8 digitos) tem espaco pequeno: SHA-256 puro seria revertido por
// forca bruta instantanea a partir de uma copia do banco. O HMAC exige tambem a chave,
// que fica fora do banco. Producao sempre tem SECURITY_EVENT_HMAC_KEY (validado no boot);
// fora dela usa uma chave fixa de desenvolvimento para sobreviver a reinicios do tsx watch.
const shortCodeHashKey = env.SECURITY_EVENT_HMAC_KEY ||
  (isProduction ? randomBytes(32) : "site-universe-short-code-dev-only");

export class TokenService {
  generateSecureToken(bytes = 32) {
    return this.generateOpaqueToken(bytes);
  }

  generateOpaqueToken(bytes = 32) {
    return randomBytes(bytes).toString("base64url");
  }

  hashToken(token: string) {
    return createHash("sha256").update(token, "utf8").digest("hex");
  }

  hashShortCode(code: string) {
    return createHmac("sha256", shortCodeHashKey).update("short-code:v1:").update(code, "utf8").digest("hex");
  }

  hashOptionalValue(value: string | undefined) {
    if (!value) {
      return null;
    }

    return createHmac("sha256", privacyHashKey).update("request-identifier:v1:").update(value, "utf8").digest("hex");
  }
}

export const tokenService = new TokenService();
