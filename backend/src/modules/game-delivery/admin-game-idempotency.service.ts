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

export type AdminGameReconciliationDecision = "confirmed" | "not_applied";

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

    // A chave automatica muda por janela, mas um resultado externo desconhecido nao
    // pode ser contornado esperando a janela seguinte ou omitindo o header.
    const unresolved = await prisma.idempotencyKey.findFirst({
      where: {
        scope: ADMIN_GAME_ACTION_SCOPE,
        userId: input.actorId,
        requestHash,
        status: "unknown_external_outcome"
      },
      select: { id: true }
    });
    if (unresolved) {
      throw new AppError(409, "CONFLICT", "Acao requer reconciliacao manual antes de nova tentativa.");
    }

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


      if (existing.status === "manual_retry_allowed") {
        const claimed = await prisma.idempotencyKey.updateMany({
          where: { id: existing.id, status: "manual_retry_allowed" },
          data: { status: "processing", responseStatus: null, responseBody: Prisma.JsonNull }
        });
        if (claimed.count === 1) return { kind: "claimed", id: existing.id, key };
        return this.prepare(input);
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

  // Falha ANTES de qualquer escrita externa (ex.: espera do lock da conta cancelada):
  // nada aconteceu no GF, entao a reserva e removida e a mesma chave pode ser reusada.
  // So remove se ainda estiver "processing"; nunca toca em resultado desconhecido.
  releaseUndispatched(id: string) {
    return prisma.idempotencyKey.deleteMany({
      where: { id, scope: ADMIN_GAME_ACTION_SCOPE, status: "processing" }
    });
  }

  markUnknownExternalOutcome(id: string, reason: string) {
    return prisma.idempotencyKey.updateMany({
      where: { id, status: "processing" },
      data: {
        status: "unknown_external_outcome",
        responseStatus: null,
        responseBody: { reason, markedAt: new Date().toISOString() }
      }
    });
  }

  listUnknownExternalOutcomes() {
    return prisma.idempotencyKey.findMany({
      where: { scope: ADMIN_GAME_ACTION_SCOPE, status: "unknown_external_outcome" },
      orderBy: { updatedAt: "asc" },
      take: 100,
      select: {
        id: true,
        key: true,
        userId: true,
        requestMethod: true,
        requestPath: true,
        responseBody: true,
        createdAt: true,
        updatedAt: true
      }
    });
  }

  async reconcile(id: string, decision: AdminGameReconciliationDecision) {
    const status = decision === "confirmed" ? "succeeded" : "manual_retry_allowed";
    const responseStatus = decision === "confirmed" ? 200 : null;
    const responseBody = decision === "confirmed"
      ? { ok: true, reconciledManually: true }
      : Prisma.JsonNull;
    const updated = await prisma.idempotencyKey.updateMany({
      where: { id, scope: ADMIN_GAME_ACTION_SCOPE, status: "unknown_external_outcome" },
      data: { status, responseStatus, responseBody }
    });
    if (updated.count !== 1) {
      throw new AppError(409, "CONFLICT", "Acao nao esta pendente de reconciliacao.");
    }
    return { id, status, retryAllowed: decision === "not_applied" };
  }
}

export const adminGameIdempotencyService = new AdminGameIdempotencyService();
