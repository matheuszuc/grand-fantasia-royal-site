import { createHash, createHmac, randomBytes } from "node:crypto";
import { env } from "../../config/env.js";

const privacyHashKey = env.SECURITY_EVENT_HMAC_KEY || randomBytes(32);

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

  hashOptionalValue(value: string | undefined) {
    if (!value) {
      return null;
    }

    return createHmac("sha256", privacyHashKey).update("request-identifier:v1:").update(value, "utf8").digest("hex");
  }
}

export const tokenService = new TokenService();
