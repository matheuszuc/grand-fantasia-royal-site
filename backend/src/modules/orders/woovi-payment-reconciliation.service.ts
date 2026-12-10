import { randomUUID } from "node:crypto";

import { Prisma } from "@prisma/client";
import cron from "node-cron";

import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { trackScheduledOperation } from "../../utils/server-shutdown.js";
import { prisma } from "../../database/prisma.js";
import { LEGACY_BATTLE_PASS_PREMIUM_REWARD_TYPE } from "./legacy-reward-types.js";
import { getPaymentProvider } from "../payments/payment-provider.factory.js";
import { ordersService } from "./orders.service.js";
import { autoReconcileWooviOrder, type AutoReconcileOutcome } from "./woovi-auto-reconcile.js";

// Reconciliador GERAL de compras Woovi (Royal Coin) cujo webhook nao chegou.
// - Pedidos do Passe Premium (descontinuado) ficam de fora: nunca sao creditados;
//   ficam para revisao manual (ver legacy-reward-types.ts).
// - Aprovacao sempre via approvePaymentFromVerifiedWebhook (FOR UPDATE +
//   idempotencia): webhook, polling do usuario e este cron podem ver COMPLETED ao
//   mesmo tempo e so um cria carteira/entrega/Escala.
// - Credito manual de AP compativel bloqueia a aprovacao automatica.
// - DESABILITADO por padrao (expressao vazia) ate a reconciliacao manual de rollout.

const LEASE_SCOPE = "job_lease";
const LEASE_KEY = "woovi_payment_reconciliation";
const LEASE_MS = 4 * 60 * 1000;
const ORDER_STATE_SCOPE = "woovi_payment_reconcile";
const ORDER_STATE_TTL_MS = 15 * 24 * 60 * 60 * 1000;
const MIN_ORDER_AGE_MS = 2 * 60 * 1000;
const MAX_ORDER_AGE_MS = 14 * 24 * 60 * 60 * 1000;
const BASE_BACKOFF_MS = 5 * 60 * 1000;
const MAX_BACKOFF_MS = 6 * 60 * 60 * 1000;
const RUN_BUDGET_MS = LEASE_MS - 60 * 1000;

type OrderState = { attempts: number; nextAttemptAt: string; lastResult: string };

export type WooviReconciliationSummary = {
  skipped?: "provider_disabled" | "locked";
  checked: number;
  approved: number;
  alreadyApproved: number;
  held: number;
  stillPending: number;
  notPaid: number;
  blockedManualCredit: number;
  mismatches: number;
  rejected: number;
  providerFailures: number;
  // Erros locais inesperados (Prisma, constraint, bug) isolados por pedido.
  errors: number;
  // Falhas ao gravar o estado/backoff do pedido (o lote continua).
  stateSaveErrors: number;
  // Pedidos com cupom reservado e sem cobranca registrada, resolvidos pela Woovi.
  chargelessCouponOrdersClosed?: number;
};

function emptySummary(skipped?: WooviReconciliationSummary["skipped"]): WooviReconciliationSummary {
  return {
    ...(skipped ? { skipped } : {}),
    checked: 0, approved: 0, alreadyApproved: 0, held: 0, stillPending: 0, notPaid: 0,
    blockedManualCredit: 0, mismatches: 0, rejected: 0, providerFailures: 0, errors: 0, stateSaveErrors: 0
  };
}

export function wooviReconcileBackoffMs(attempts: number) {
  const exponent = Math.max(0, Math.min(attempts - 1, 10));
  return Math.min(BASE_BACKOFF_MS * 2 ** exponent, MAX_BACKOFF_MS);
}

function readState(value: Prisma.JsonValue | null | undefined): OrderState | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const row = value as Record<string, unknown>;
  if (typeof row.attempts !== "number" || typeof row.nextAttemptAt !== "string") return null;
  return { attempts: row.attempts, nextAttemptAt: row.nextAttemptAt, lastResult: String(row.lastResult ?? "unknown") };
}

// Codigo seguro para log/estado: nunca a mensagem bruta (pode conter dados da query).
export function safeErrorCode(error: unknown) {
  if (error instanceof Prisma.PrismaClientKnownRequestError) return error.code;
  if (error instanceof AppError) return error.code;
  if (error instanceof Prisma.PrismaClientUnknownRequestError) return "prisma_unknown";
  if (error instanceof Prisma.PrismaClientValidationError) return "prisma_validation";
  if (error instanceof Prisma.PrismaClientInitializationError) return "prisma_init";
  if (error instanceof Prisma.PrismaClientRustPanicError) return "prisma_panic";
  return "unexpected";
}

function tally(summary: WooviReconciliationSummary, outcome: AutoReconcileOutcome) {
  switch (outcome.kind) {
    case "approved":
      if (outcome.alreadyApproved) summary.alreadyApproved += 1;
      else if (outcome.held) summary.held += 1;
      else summary.approved += 1;
      break;
    case "pending": summary.stillPending += 1; break;
    case "not_paid": summary.notPaid += 1; break;
    case "blocked_manual_credit": summary.blockedManualCredit += 1; break;
    case "mismatch": summary.mismatches += 1; break;
    case "rejected": summary.rejected += 1; break;
    case "provider_failure": summary.providerFailures += 1; break;
    case "skipped": break;
  }
}

export class WooviPaymentReconciliationService {
  async runOnce(now = new Date()): Promise<WooviReconciliationSummary> {
    if (!getPaymentProvider().isEnabled()) return emptySummary("provider_disabled");
    const leaseToken = await this.acquireLease(now);
    if (!leaseToken) return emptySummary("locked");

    const startedAt = Date.now();
    const summary = emptySummary();
    try {
      const batchSize = env.WOOVI_PAYMENT_RECONCILE_BATCH_SIZE;
      // nextAttemptAt is written as a UTC ISO string, so text order matches time order.
      // Apply backoff before LIMIT so old orders waiting to retry cannot occupy the batch.
      const dueRows = await prisma.$queryRaw<{ id: string }[]>`
        SELECT orders.id
        FROM orders
        JOIN payments ON payments.id = orders.payment_id
        LEFT JOIN idempotency_keys AS retry
          ON retry.scope = ${ORDER_STATE_SCOPE} AND retry.key = orders.id::text
        WHERE orders.reward_type <> ${LEGACY_BATTLE_PASS_PREMIUM_REWARD_TYPE}
          AND orders.status IN ('pending_payment', 'expired')
          AND orders.created_at BETWEEN ${new Date(now.getTime() - MAX_ORDER_AGE_MS)}
            AND ${new Date(now.getTime() - MIN_ORDER_AGE_MS)}
          AND payments.provider = 'woovi'
          AND payments.status IN ('pending', 'processing', 'expired')
          AND (payments.provider_payment_id IS NOT NULL OR payments.provider_txid IS NOT NULL)
          AND COALESCE(retry.response_body->>'nextAttemptAt', '') <= ${now.toISOString()}
        ORDER BY orders.created_at, orders.id
        LIMIT ${batchSize}
      `;
      const dueIds = dueRows.map(({ id }) => id);
      const [due, states] = dueIds.length > 0
        ? await Promise.all([
          prisma.order.findMany({
            where: { id: { in: dueIds } },
            include: { payment: true },
            orderBy: [{ createdAt: "asc" }, { id: "asc" }]
          }),
          prisma.idempotencyKey.findMany({ where: { scope: ORDER_STATE_SCOPE, key: { in: dueIds } } })
        ])
        : [[], []];
      const stateByOrder = new Map(states.map((row) => [row.key, readState(row.responseBody)]));

      for (const order of due) {
        if (Date.now() - startedAt > RUN_BUDGET_MS) break;
        summary.checked += 1;
        const attempts = (stateByOrder.get(order.id)?.attempts ?? 0) + 1;
        const nextAttemptAt = new Date(now.getTime() + wooviReconcileBackoffMs(attempts)).toISOString();

        // Isolamento por pedido: um erro local inesperado (Prisma, constraint, bug)
        // recebe backoff e o lote segue. Sem isso o pedido problematico voltava como
        // o mais antigo em toda passada e travava os demais (starvation).
        let outcome: AutoReconcileOutcome;
        try {
          outcome = await autoReconcileWooviOrder(order, "woovi_reconciliation_cron", (input) => ordersService.approvePaymentFromVerifiedWebhook(input));
        } catch (error) {
          const code = safeErrorCode(error);
          summary.errors += 1;
          console.error("[woovi-reconcile] order reconciliation failed", { orderNumber: order.orderNumber, orderId: order.id, error: code });
          await this.saveOrderStateSafely(summary, order, { attempts, nextAttemptAt, lastResult: `error:${code}` }, false);
          continue;
        }

        tally(summary, outcome);
        await this.saveOrderStateSafely(summary, order, {
          attempts,
          nextAttemptAt,
          lastResult: outcome.kind === "mismatch" || outcome.kind === "rejected" ? `${outcome.kind}:${outcome.reason}` : outcome.kind
        }, outcome.kind === "approved");

        // Woovi indisponivel/limitando: encerra a passada sem martelar a API.
        if (outcome.kind === "provider_failure") break;
      }
      // Pedidos sem cobranca registrada (criacao ambigua) nao entram na consulta acima:
      // sem isso a reserva do cupom ficaria presa ate o jogador voltar a loja.
      if (Date.now() - startedAt <= RUN_BUDGET_MS) {
        try {
          const resolved = await ordersService.resolveChargelessCouponOrders({ limit: batchSize });
          summary.chargelessCouponOrdersClosed = resolved.filter((item) => item.resolution === "closed").length;
        } catch (error) {
          console.error("[woovi-reconcile] chargeless coupon orders failed", { error: safeErrorCode(error) });
        }
      }
    } finally {
      await this.releaseLease(leaseToken);
    }
    return summary;
  }

  // Falha ao gravar o backoff nao e escondida (log + contador), mas tambem nao derruba
  // o lote: o pedido so volta a ser consultado antes do previsto, sempre sob o mesmo
  // fluxo idempotente de aprovacao.
  private async saveOrderStateSafely(
    summary: WooviReconciliationSummary,
    order: { id: string; orderNumber: string },
    state: OrderState,
    resolved: boolean
  ) {
    try {
      await this.saveOrderState(order.id, state, resolved);
    } catch (error) {
      summary.stateSaveErrors += 1;
      console.error("[woovi-reconcile] failed to save order reconciliation state", {
        orderNumber: order.orderNumber,
        orderId: order.id,
        error: safeErrorCode(error)
      });
    }
  }

  private async saveOrderState(orderId: string, state: OrderState, resolved: boolean) {
    const data = {
      status: resolved ? "succeeded" : "processing",
      responseBody: state as unknown as Prisma.InputJsonValue,
      lockedUntil: null,
      expiresAt: new Date(Date.now() + ORDER_STATE_TTL_MS)
    };
    await prisma.idempotencyKey.upsert({
      where: { scope_key: { scope: ORDER_STATE_SCOPE, key: orderId } },
      create: { scope: ORDER_STATE_SCOPE, key: orderId, requestMethod: "CRON", requestPath: LEASE_KEY, ...data },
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
    const created = await prisma.idempotencyKey.createMany({
      data: [{ scope: LEASE_SCOPE, key: LEASE_KEY, ...data }],
      skipDuplicates: true
    });
    if (created.count === 1) return token;
    const reclaimed = await prisma.idempotencyKey.updateMany({
      where: { scope: LEASE_SCOPE, key: LEASE_KEY, OR: [{ lockedUntil: null }, { lockedUntil: { lte: now } }] },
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

export const wooviPaymentReconciliationService = new WooviPaymentReconciliationService();

// Nunca lanca: em falha, loga e encerra.
export async function runWooviPaymentReconciliationJob(now = new Date()) {
  try {
    const summary = await wooviPaymentReconciliationService.runOnce(now);
    if (summary.checked > 0 || summary.skipped === "provider_disabled") {
      console.log("woovi payment reconciliation finished", summary);
    }
    return summary;
  } catch (error) {
    console.error("woovi payment reconciliation failed", error);
    return null;
  }
}

// Expressao vazia (padrao) => cron NAO registrado.
export function registerWooviPaymentReconciliationCron() {
  const expression = (env.WOOVI_PAYMENT_RECONCILE_CRON_EXPRESSION ?? "").trim();
  if (!expression) return;
  if (!cron.validate(expression)) {
    console.warn("woovi payment reconciliation cron: invalid WOOVI_PAYMENT_RECONCILE_CRON_EXPRESSION, cron not registered");
    return;
  }
  return cron.schedule(expression, () => {
    return trackScheduledOperation(() => runWooviPaymentReconciliationJob(), "woovi_payment_reconciliation");
  }, { noOverlap: true });
}
