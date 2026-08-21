import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import {
  addHours,
  hashRequest,
  idempotencyKeySchema
} from "../idempotency/idempotency.utils.js";

const ADMIN_GAME_ACTION_SCOPE = "admin_game_action";
const AUTOMATIC_KEY_WINDOW_MS = 10 * 60 * 1000;

type PrepareAdminGameActionInput = {
  actorId: string | null;
  explicitKey?: string;
  method: string;
  path: string;
  payload: Record<string, unknown>;
  now?: Date;
};

type PreparedAdminGameAction =
  | {
      kind: "claimed";
      id: string;
      key: string;
    }
  | {
      kind: "replay";
      key: string;
      statusCode: number;
      body: Prisma.JsonValue;
    };

function isUniqueError(error: unknown) {
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") ||
    (typeof error === "object" && error !== null && "code" in error && error.code === "P2002")
  );
}

function automaticKey(input: PrepareAdminGameActionInput, now: Date) {
  const window = Math.floor(now.getTime() / AUTOMATIC_KEY_WINDOW_MS);
  return `auto:${hashRequest({
    actorId: input.actorId,
    method: input.method,
    path: input.path,
    payload: input.payload,
    window
  })}`;
}

export class AdminGameIdempotencyService {
  async prepare(input: PrepareAdminGameActionInput): Promise<PreparedAdminGameAction> {
    const now = input.now ?? new Date();
    const key = input.explicitKey
      ? idempotencyKeySchema.parse(input.explicitKey)
      : automaticKey(input, now);
    const requestHash = hashRequest({
      scope: ADMIN_GAME_ACTION_SCOPE,
      actorId: input.actorId,
      method: input.method,
      path: input.path,
      payload: input.payload
    });

    const existing = await prisma.idempotencyKey.findUnique({
      where: {
        scope_key: {
          scope: ADMIN_GAME_ACTION_SCOPE,
          key
        }
      }
    });

    if (existing) {
      if (existing.userId !== input.actorId || existing.requestHash !== requestHash) {
        throw new AppError(409, "CONFLICT", "Idempotency-Key reutilizada com dados diferentes.");
      }

      if (
        existing.status === "succeeded" &&
        existing.responseStatus !== null &&
        existing.responseBody !== null
      ) {
        return {
          kind: "replay",
          key,
          statusCode: existing.responseStatus,
          body: existing.responseBody
        };
      }

      // Uma acao externa iniciada nunca e retomada automaticamente: se o processo caiu
      // depois da escrita no GF, apenas reconciliacao manual pode decidir o resultado.
      throw new AppError(409, "CONFLICT", "Acao administrativa ja esta em processamento ou requer reconciliacao.");
    }

    try {
      const created = await prisma.idempotencyKey.create({
        data: {
          scope: ADMIN_GAME_ACTION_SCOPE,
          key,
          userId: input.actorId,
          requestMethod: input.method,
          requestPath: input.path,
          requestHash,
          status: "processing",
          responseStatus: null,
          responseBody: Prisma.JsonNull,
          lockedUntil: null,
          expiresAt: addHours(now, 24)
        }
      });

      return { kind: "claimed", id: created.id, key };
    } catch (error) {
      if (!isUniqueError(error)) throw error;
      return this.prepare(input);
    }
  }

  complete(id: string, statusCode: number, body: Prisma.InputJsonObject) {
    return prisma.idempotencyKey.update({
      where: { id },
      data: {
        status: "succeeded",
        responseStatus: statusCode,
        responseBody: body,
        lockedUntil: null
      }
    });
  }
}

export const adminGameIdempotencyService = new AdminGameIdempotencyService();
