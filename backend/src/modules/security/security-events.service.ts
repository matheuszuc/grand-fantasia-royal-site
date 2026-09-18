import { Prisma } from "@prisma/client";
import { createHmac, randomBytes } from "node:crypto";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { tokenService } from "./token.service.js";

const THROTTLED_EVENT_TYPES = new Set([
  "FORBIDDEN_ORIGIN",
  "CSRF_FAILED",
  "LOGIN_REJECTED_RECAPTCHA",
  "REGISTER_REJECTED_RECAPTCHA",
  "FORGOT_PASSWORD_REJECTED_RECAPTCHA",
  "RECAPTCHA_FALLBACK_RATE_LIMITED",
  "RECAPTCHA_FALLBACK_FAILED",
  "LOGIN_BLOCKED_RATE_LIMIT",
  "REGISTER_BLOCKED_RATE_LIMIT",
  "ADMIN_WRITE_BLOCKED_RATE_LIMIT",
  "ADMIN_READ_BLOCKED_RATE_LIMIT",
  "ACCOUNT_MIGRATION_BLOCKED_RATE_LIMIT"
]);

type RecordSecurityEventInput = {
  userId?: string | null;
  eventType: string;
  ip?: string;
  userAgent?: string;
  metadata?: Prisma.InputJsonValue;
};

// Chave efemera de desenvolvimento: gerada aleatoriamente a cada boot quando
// SECURITY_EVENT_HMAC_KEY nao esta definida (a variavel e obrigatoria em producao,
// ver env.ts). Antes o fallback era derivado de DATABASE_URL — ou seja, de uma
// credencial de banco. Nunca derive a chave de outro segredo existente.
const ephemeralDevelopmentHmacKey = randomBytes(32).toString("hex");

export class SecurityEventsService {
  hashSensitiveValue(value: string) {
    const key = env.SECURITY_EVENT_HMAC_KEY ?? ephemeralDevelopmentHmacKey;
    return createHmac("sha256", key).update(value, "utf8").digest("hex");
  }

  async record(input: RecordSecurityEventInput) {
    try {
      const ipHash = tokenService.hashOptionalValue(input.ip);
      if (THROTTLED_EVENT_TYPES.has(input.eventType)) {
        const windowMs = env.SECURITY_EVENT_WRITE_WINDOW_SECONDS * 1000;
        const bucketStart = new Date(Math.floor(Date.now() / windowMs) * windowMs);
        const reserved = await prisma.$queryRaw<Array<{ event_count: number }>>`
          INSERT INTO "security_event_write_buckets"
            ("event_type", "ip_hash", "bucket_start", "event_count", "updated_at")
          VALUES (${input.eventType}, ${ipHash ?? "unknown"}, ${bucketStart}, 1, CURRENT_TIMESTAMP)
          ON CONFLICT ("event_type", "ip_hash", "bucket_start") DO UPDATE
             SET "event_count" = "security_event_write_buckets"."event_count" + 1,
                 "updated_at" = CURRENT_TIMESTAMP
           WHERE "security_event_write_buckets"."event_count" < ${env.SECURITY_EVENT_WRITE_LIMIT}
          RETURNING "event_count"
        `;
        if (reserved.length === 0) return;
      }
      await prisma.securityEvent.create({
        data: {
          userId: input.userId ?? null,
          eventType: input.eventType,
          ipHash,
          userAgent: input.userAgent ?? null,
          metadata: input.metadata ?? undefined
        }
      });
    } catch (error) {
      console.warn("Failed to record security event", error);
    }
  }
}

export const securityEventsService = new SecurityEventsService();
