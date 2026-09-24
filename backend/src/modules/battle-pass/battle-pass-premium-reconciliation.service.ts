import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { getPaymentProvider } from "../payments/payment-provider.factory.js";
import { BATTLE_PASS_PREMIUM_REWARD_TYPE } from "./battle-pass.logic.js";
import { verifyPremiumChargeWithProvider } from "./battle-pass-premium-payment.service.js";

// Lease global (persistido no banco) que impede execucoes concorrentes entre
// instancias do backend ou apos um restart no meio da execucao.
const LEASE_SCOPE = "job_lease";
const LEASE_KEY = "battle_pass_premium_reconciliation";
const LEASE_MS = 4 * 60 * 1000;
// Estado de backoff por pedido (tentativas, proxima consulta), tambem persistido.
const ORDER_STATE_SCOPE = "battle_pass_premium_reconcile";
const ORDER_STATE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
// Da uma folga para o webhook chegar antes da primeira consulta.
const MIN_ORDER_AGE_MS = 2 * 60 * 1000;
// Janela maxima de reconciliacao automatica: depois disso so webhook, a verificacao
// ao abrir a pagina do Passe ou reconciliacao manual.
const MAX_ORDER_AGE_MS = 72 * 60 * 60 * 1000;
const BASE_BACKOFF_MS = 5 * 60 * 1000;
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;
// Margem antes do fim do lease para nao iniciar consultas que o ultrapassem.
const RUN_BUDGET_MS = LEASE_MS - 60 * 1000;

type OrderReconcileState = {
  attempts: number;
  failures: number;
  nextAttemptAt: string;
  lastResult: string;
};

export type PremiumReconciliationSummary = {
  skipped?: "disabled" | "provider_disabled" | "locked";
  checked: number;
  approved: number;
  held: number;
  duplicates: number;
  closed: number;
  stillPending: number;
  unresolved: number;
  providerFailures: number;
};

function emptySummary(skipped?: PremiumReconciliationSummary["skipped"]): PremiumReconciliationSummary {
  return {
    ...(skipped ? { skipped } : {}),
    checked: 0,
    approved: 0,
    held: 0,
    duplicates: 0,
    closed: 0,
    stillPending: 0,
    unresolved: 0,
    providerFailures: 0
  };
}

function isUniqueError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

function readState(value: Prisma.JsonValue | null | undefined): OrderReconcileState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.attempts !== "number" || typeof row.nextAttemptAt !== "string") return null;
  return {
    attempts: row.attempts,
    failures: typeof row.failures === "number" ? row.failures : 0,
    nextAttemptAt: row.nextAttemptAt,
    lastResult: typeof row.lastResult === "string" ? row.lastResult : "unknown"
  };
}

export function premiumReconcileBackoffMs(attempts: number) {
  const exponent = Math.max(0, Math.min(attempts - 1, 10));
  return Math.min(BASE_BACKOFF_MS * 2 ** exponent, MAX_BACKOFF_MS);
}

export class BattlePassPremiumReconciliationService {
  async runOnce(now = new Date()): Promise<PremiumReconciliationSummary> {
    if (!getPaymentProvider().isEnabled()) return emptySummary("provider_disabled");

    const leaseToken = await this.acquireLease(now);
    if (!leaseToken) return emptySummary("locked");

    const startedAt = Date.now();
    const summary = emptySummary();
    try {
      const batchSize = env.BATTLE_PASS_PREMIUM_RECONCILE_BATCH_SIZE;
      const candidates = await prisma.order.findMany({
        where: {
          rewardType: BATTLE_PASS_PREMIUM_REWARD_TYPE,
          status: "pending_payment",
          createdAt: {
            gte: new Date(now.getTime() - MAX_ORDER_AGE_MS),
            lte: new Date(now.getTime() - MIN_ORDER_AGE_MS)
          },
          payment: {
            is: {
              provider: "woovi",
              status: { in: ["pending", "processing"] },
              OR: [{ providerPaymentId: { not: null } }, { providerTxid: { not: null } }]
            }
          }
        },
        orderBy: { createdAt: "asc" },
        take: batchSize * 5,
        include: { payment: true }
      });

      const states = candidates.length > 0
        ? await prisma.idempotencyKey.findMany({
            where: { scope: ORDER_STATE_SCOPE, key: { in: candidates.map((order) => order.id) } }
          })
        : [];
      const stateByOrder = new Map(states.map((row) => [row.key, readState(row.responseBody)]));
      const due = candidates
        .filter((order) => {
          const state = stateByOrder.get(order.id);
          return !state || new Date(state.nextAttemptAt).getTime() <= now.getTime();
        })
        .slice(0, batchSize);

      for (const order of due) {
        if (Date.now() - startedAt > RUN_BUDGET_MS) break;

        summary.checked += 1;
        const verification = await verifyPremiumChargeWithProvider(
          order,
          "battle_pass_premium_reconciliation"
        );
        const previous = stateByOrder.get(order.id);
        const attempts = (previous?.attempts ?? 0) + 1;
        let failures = previous?.failures ?? 0;
        let lastResult: string = verification.kind;

        if (verification.kind === "approved") {
          if (verification.duplicate) summary.duplicates += 1;
          else if (verification.held) summary.held += 1;
          else summary.approved += 1;
        } else if (verification.kind === "closed") {
          summary.closed += 1;
        } else if (verification.kind === "pending") {
          summary.stillPending += 1;
        } else {
          summary.unresolved += 1;
          lastResult = verification.reason;
          if (verification.providerFailure) {
            summary.providerFailures += 1;
            failures += 1;
          }
        }

        await this.saveOrderState(order.id, {
          attempts,
          failures,
          nextAttemptAt: new Date(now.getTime() + premiumReconcileBackoffMs(attempts)).toISOString(),
          lastResult
        }, verification.kind === "approved" || verification.kind === "closed");

        // Woovi indisponivel/limitando: encerra a passada; as demais ficam para a
        // proxima execucao (sem martelar a API).
        if (verification.kind === "unresolved" && verification.providerFailure) break;
      }
    } finally {
      await this.releaseLease(leaseToken);
    }

    return summary;
  }

  private async saveOrderState(orderId: string, state: OrderReconcileState, resolved: boolean) {
    const expiresAt = new Date(Date.now() + ORDER_STATE_TTL_MS);
    const data = {
      status: resolved ? "succeeded" : "processing",
      responseBody: state as unknown as Prisma.InputJsonValue,
      lockedUntil: null,
      expiresAt
    };
    await prisma.idempotencyKey.upsert({
      where: { scope_key: { scope: ORDER_STATE_SCOPE, key: orderId } },
      create: {
        scope: ORDER_STATE_SCOPE,
        key: orderId,
        requestMethod: "CRON",
        requestPath: "battle_pass_premium_reconciliation",
        ...data
      },
      update: data
    });
  }

  private async acquireLease(now: Date) {
    const token = randomUUID();
    const data = {
      requestMethod: "CRON",
      requestPath: LEASE_KEY,
      requestHash: token,
      status: "processing",
      lockedUntil: new Date(now.getTime() + LEASE_MS),
      expiresAt: new Date(now.getTime() + ORDER_STATE_TTL_MS)
    };

    try {
      await prisma.idempotencyKey.create({ data: { scope: LEASE_SCOPE, key: LEASE_KEY, ...data } });
      return token;
    } catch (error) {
      if (!isUniqueError(error)) throw error;
    }

    // Lease expirado (instancia caiu/reiniciou no meio) ou liberado: retoma.
    const reclaimed = await prisma.idempotencyKey.updateMany({
      where: {
        scope: LEASE_SCOPE,
        key: LEASE_KEY,
        OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }]
      },
      data
    });
    return reclaimed.count === 1 ? token : null;
  }

  private async releaseLease(token: string) {
    await prisma.idempotencyKey.updateMany({
      where: { scope: LEASE_SCOPE, key: LEASE_KEY, requestHash: token },
      data: { status: "succeeded", lockedUntil: null }
    });
  }
}

export const battlePassPremiumReconciliationService = new BattlePassPremiumReconciliationService();
