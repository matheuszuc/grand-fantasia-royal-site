import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { addHours, addMinutes, hashRequest } from "../idempotency/idempotency.utils.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";

type RewardTx = Prisma.TransactionClient;

type AddProgressInput = {
  userId: string;
  walletTransactionId: string;
  paymentId?: string | null;
  orderId?: string | null;
  amountUp: number;
  requestInfo?: AuditRequestInfo;
};

type ClaimInput = {
  userId: string;
  tierCode: string;
  body: unknown;
  idempotencyKey: string;
  requestInfo: AuditRequestInfo & {
    method?: string;
    path?: string;
  };
};

const rewardTierClaimScope = "reward_tier_claim";

export function calculateRewardCycleCarryOver(accumulatedUp: number, finalThreshold: number) {
  return Math.max(accumulatedUp - finalThreshold, 0);
}

function toPublicTier(tier: {
  code: string;
  name: string;
  requiredUpTotal: number;
  displayOrder: number;
  items: Array<{
    itemName: string;
    itemDescription: string | null;
    gameItemId: string;
    quantity: number;
    displayOrder: number;
  }>;
}) {
  return {
    code: tier.code,
    name: tier.name,
    requiredUpTotal: tier.requiredUpTotal,
    displayOrder: tier.displayOrder,
    items: tier.items.map((item) => ({
      itemName: item.itemName,
      itemDescription: item.itemDescription,
      gameItemId: item.gameItemId,
      quantity: item.quantity,
      displayOrder: item.displayOrder
    }))
  };
}

function isClaimResponse(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && "claim" in value);
}

export class UserRewardCycleService {
  async getPublicTiers() {
    const tiers = await prisma.rewardTier.findMany({
      where: {
        isActive: true
      },
      include: {
        items: {
          orderBy: {
            displayOrder: "asc"
          },
          select: {
            itemName: true,
            itemDescription: true,
            gameItemId: true,
            quantity: true,
            displayOrder: true
          }
        }
      },
      orderBy: {
        displayOrder: "asc"
      }
    });

    return {
      tiers: tiers.map(toPublicTier)
    };
  }

  async getOrCreateActiveCycle(userId: string) {
    return prisma.$transaction((tx) => this.getOrCreateActiveCycleTx(tx, userId));
  }

  async getCurrentScaleProgress(userId: string) {
    return prisma.$transaction(async (tx) => {
      const cycle = await this.getOrCreateActiveCycleTx(tx, userId);
      const [tiers, claims] = await Promise.all([
        tx.rewardTier.findMany({
          where: {
            isActive: true
          },
          include: {
            items: {
              orderBy: {
                displayOrder: "asc"
              },
              select: {
                itemName: true,
                itemDescription: true,
                gameItemId: true,
                quantity: true,
                displayOrder: true
              }
            }
          },
          orderBy: {
            displayOrder: "asc"
          }
        }),
        tx.userRewardTierClaim.findMany({
          where: {
            userRewardCycleId: cycle.id
          },
          include: {
            rewardTier: true
          }
        })
      ]);
      const claimsByTierId = new Map(claims.map((claim) => [claim.rewardTierId, claim]));
      const nextTier =
        tiers.find((tier) => tier.requiredUpTotal > cycle.accumulatedUp) ??
        tiers[tiers.length - 1] ??
        null;

      return {
        currentCycle: {
          cycleNumber: cycle.cycleNumber,
          accumulatedUp: cycle.accumulatedUp,
          status: cycle.status
        },
        nextTier: nextTier
          ? {
              code: nextTier.code,
              name: nextTier.name,
              requiredUpTotal: nextTier.requiredUpTotal,
              missingUp: Math.max(0, nextTier.requiredUpTotal - cycle.accumulatedUp)
            }
          : null,
        tiers: tiers.map((tier) => {
          const claim = claimsByTierId.get(tier.id);
          const publicTier = toPublicTier(tier);

          return {
            ...publicTier,
            status: claim
              ? claim.deliveryStatus === "delivered" || claim.deliveryStatus === "delivered_manual"
                ? "delivered"
                : claim.status === "claimed"
                  ? "claimed"
                  : "delivery_pending"
              : cycle.accumulatedUp >= tier.requiredUpTotal
                ? "eligible"
                : "locked"
          };
        })
      };
    });
  }

  async addProgressFromPaymentTx(tx: RewardTx, input: AddProgressInput) {
    if (input.amountUp <= 0) {
      throw new AppError(409, "CONFLICT", "Quantidade de AP invalida para progresso.");
    }

    const existingEvent = await tx.userRewardCycleProgressEvent.findUnique({
      where: {
        walletTransactionId: input.walletTransactionId
      }
    });

    if (existingEvent) {
      return {
        created: false,
        event: existingEvent
      };
    }

    const cycle = await this.getOrCreateActiveCycleTx(tx, input.userId);
    const event = await tx.userRewardCycleProgressEvent.create({
      data: {
        userId: input.userId,
        userRewardCycleId: cycle.id,
        walletTransactionId: input.walletTransactionId,
        paymentId: input.paymentId ?? null,
        orderId: input.orderId ?? null,
        amountUp: input.amountUp,
        sourceType: "payment_purchase",
        sourceId: input.walletTransactionId
      }
    });
    await tx.userRewardCycle.update({
      where: {
        id: cycle.id
      },
      data: {
        accumulatedUp: {
          increment: input.amountUp
        }
      }
    });
    await recordPaymentAudit(tx, {
      actorType: "system",
      eventType: "REWARD_CYCLE_PROGRESS_ADDED",
      entityType: "user_reward_cycle",
      entityId: cycle.id,
      userId: input.userId,
      orderId: input.orderId ?? null,
      paymentId: input.paymentId ?? null,
      walletTransactionId: input.walletTransactionId,
      requestInfo: input.requestInfo,
      success: true,
      metadata: {
        amountUp: input.amountUp,
        progressEventId: event.id
      }
    });

    return {
      created: true,
      event
    };
  }

  // Núcleo compartilhado entre o resgate do usuário (claimTier) e a concessão manual
  // pela ferramenta administrativa (adminGrantTier): cria o claim, a reward delivery, a
  // game delivery (via createRewardBoxDeliveryTx) e aplica a conclusão automática de ciclo
  // (encerrar + carry-over) quando todos os tiers ativos foram resgatados. Pressupõe que o
  // chamador JÁ validou, com a linha do ciclo travada (FOR UPDATE): tier ativo com
  // boxGameItemId presente, elegibilidade (accumulatedUp >= requiredUpTotal) e ausência de
  // claim para (ciclo, tier). Não faz o audit da AÇÃO (REWARD_TIER_CLAIM_CREATED / admin
  // grant) — isso fica no chamador, pois o actorType difere; mas emite os audits de DOMÍNIO
  // do rollover (REWARD_CYCLE_COMPLETED / REWARD_CYCLE_ROLLOVER_CARRY_OVER, actorType
  // system), idênticos para os dois chamadores.
  private async createTierClaimWithDeliveryTx(
    tx: RewardTx,
    input: {
      userId: string;
      cycle: { id: string; cycleNumber: number; accumulatedUp: number; status: string };
      tier: { id: string; code: string; boxGameItemId: number };
      idempotencyKey: string | null;
      requestInfo?: AuditRequestInfo;
      now: Date;
    }
  ) {
    const { userId, cycle, tier, idempotencyKey, requestInfo, now } = input;

    const claim = await tx.userRewardTierClaim.create({
      data: {
        userId,
        userRewardCycleId: cycle.id,
        rewardTierId: tier.id,
        status: "delivery_pending",
        claimedAt: now,
        deliveryStatus: "pending_game_integration",
        idempotencyKey
      }
    });
    const rewardDelivery = await tx.rewardDelivery.create({
      data: {
        userId,
        status: "pending",
        rewardType: "REWARD_BOX",
        rewardAmount: 1,
        idempotencyKey: `reward_box_delivery:${claim.id}`
      }
    });
    let claimWithDelivery = await tx.userRewardTierClaim.update({
      where: {
        id: claim.id
      },
      data: {
        rewardDeliveryId: rewardDelivery.id
      }
    });
    const gameDelivery = await gameDeliveryService.createRewardBoxDeliveryTx(tx, {
      userId,
      userRewardCycleId: cycle.id,
      rewardDeliveryId: rewardDelivery.id,
      rewardTierClaimId: claim.id,
      rewardTierCode: tier.code,
      itemId: tier.boxGameItemId,
      requestInfo
    });

    if (gameDelivery.status === "failed") {
      claimWithDelivery = await tx.userRewardTierClaim.update({
        where: {
          id: claim.id
        },
        data: {
          deliveryStatus: "failed"
        }
      });
      await tx.rewardDelivery.update({
        where: {
          id: rewardDelivery.id
        },
        data: {
          status: "failed",
          failedAt: now,
          lastError: gameDelivery.lastError
        }
      });
    }

    const { shouldCompleteCycle, nextCycle } = await this.finalizeClaimCycleTx(tx, {
      userId,
      cycle,
      tier: { code: tier.code },
      now,
      requestInfo
    });

    return {
      claim: claimWithDelivery,
      rewardDelivery,
      gameDelivery,
      shouldCompleteCycle,
      nextCycle
    };
  }

  // Conclusao automatica de ciclo + rollover com carry-over, compartilhada por TODOS os
  // caminhos que criam um claim (resgate normal via createTierClaimWithDeliveryTx e
  // reconciliacao manual via createReconciliationClaimTx). A conclusao e dirigida por
  // CONTAGEM DE CLAIMS (todos os tiers ativos resgatados), NUNCA por accumulatedUp: quando
  // o claim recem-criado fecha a lista, encerra o ciclo e abre o proximo preservando a
  // sobra (calculateRewardCycleCarryOver contra o requiredUpTotal do ultimo tier ativo).
  // Emite os audits de DOMINIO do rollover (REWARD_CYCLE_COMPLETED /
  // REWARD_CYCLE_ROLLOVER_CARRY_OVER, actorType system) — identicos para os dois chamadores.
  // Pressupoe que o claim ja foi persistido dentro da MESMA transacao (para entrar na
  // contagem) e que a linha do ciclo esta travada (FOR UPDATE) pelo chamador.
  private async finalizeClaimCycleTx(
    tx: RewardTx,
    input: {
      userId: string;
      cycle: { id: string; cycleNumber: number; accumulatedUp: number; status: string };
      tier: { code: string };
      now: Date;
      requestInfo?: AuditRequestInfo;
    }
  ) {
    const { userId, cycle, tier, now, requestInfo } = input;

    const lastTier = await tx.rewardTier.findFirst({
      where: {
        isActive: true
      },
      orderBy: {
        displayOrder: "desc"
      }
    });
    const activeTierCount = await tx.rewardTier.count({
      where: {
        isActive: true
      }
    });
    const claimedTierCount = await tx.userRewardTierClaim.count({
      where: {
        userRewardCycleId: cycle.id
      }
    });
    const shouldCompleteCycle = Boolean(
      lastTier && activeTierCount > 0 && claimedTierCount === activeTierCount
    );
    let nextCycle: { cycleNumber: number; accumulatedUp: number; status: string } | null = null;

    if (shouldCompleteCycle && lastTier) {
      const carryOverUp = calculateRewardCycleCarryOver(
        cycle.accumulatedUp,
        lastTier.requiredUpTotal
      );

      await tx.userRewardCycle.update({
        where: {
          id: cycle.id
        },
        data: {
          status: "completed",
          completedAt: now,
          resetAt: now
        }
      });
      const createdNextCycle = await tx.userRewardCycle.create({
        data: {
          userId,
          cycleNumber: cycle.cycleNumber + 1,
          status: "active",
          accumulatedUp: carryOverUp,
          startedAt: now
        }
      });
      nextCycle = {
        cycleNumber: createdNextCycle.cycleNumber,
        accumulatedUp: createdNextCycle.accumulatedUp,
        status: createdNextCycle.status
      };

      await recordPaymentAudit(tx, {
        actorType: "system",
        eventType: "REWARD_CYCLE_COMPLETED",
        entityType: "user_reward_cycle",
        entityId: cycle.id,
        userId,
        requestInfo,
        success: true,
        metadata: {
          completedByTier: tier.code,
          claimedTierCount,
          activeTierCount,
          accumulatedUp: cycle.accumulatedUp,
          finalThreshold: lastTier.requiredUpTotal,
          carryOverUp
        }
      });
      await recordPaymentAudit(tx, {
        actorType: "system",
        eventType: "REWARD_CYCLE_ROLLOVER_CARRY_OVER",
        entityType: "user_reward_cycle",
        entityId: createdNextCycle.id,
        userId,
        requestInfo,
        success: true,
        metadata: {
          previousCycleId: cycle.id,
          sourceCycleId: cycle.id,
          accumulatedUp: cycle.accumulatedUp,
          finalThreshold: lastTier.requiredUpTotal,
          carryOverUp,
          reason: "cycle_rollover_carry_over"
        }
      });
    }

    return {
      shouldCompleteCycle,
      nextCycle
    };
  }

  // Reconciliacao manual (ferramenta administrativa): marca um tier como JA RESGATADO sem
  // disparar entrega no jogo. Cria o claim e o rewardDelivery ja no estado TERMINAL de
  // "entregue manualmente" (claim.status "claimed" + deliveryStatus "delivered_manual";
  // rewardDelivery.status "delivered"), MAS NAO cria GameDelivery nem chama insertRewardBox
  // — a entrega real ja aconteceu por fora (credit-ap/send-item). O deliveryStatus
  // "delivered_manual" e o valor que distingue, no banco, uma reconciliacao de uma entrega
  // automatica de verdade (auditoria/suporte); a ausencia de qualquer GameDelivery para este
  // claim e o segundo sinal. Emite o audit de DOMINIO REWARD_TIER_MANUAL_RECONCILIATION
  // (actorType system) no lugar do par GAME_DELIVERY_CREATED/DELIVERED do fluxo normal.
  // Reaproveita finalizeClaimCycleTx: dispara a conclusao de ciclo (rollover) se este for o
  // ultimo tier pendente, exatamente como o resgate normal. Pressupoe que o chamador ja
  // validou (linha do ciclo travada com FOR UPDATE): tier ativo, ausencia de claim para
  // (ciclo, tier) e guardas de conta. NAO mexe em accumulatedUp.
  private async createReconciliationClaimTx(
    tx: RewardTx,
    input: {
      userId: string;
      cycle: { id: string; cycleNumber: number; accumulatedUp: number; status: string };
      tier: { id: string; code: string };
      idempotencyKey: string | null;
      requestInfo?: AuditRequestInfo;
      now: Date;
    }
  ) {
    const { userId, cycle, tier, idempotencyKey, requestInfo, now } = input;

    const claim = await tx.userRewardTierClaim.create({
      data: {
        userId,
        userRewardCycleId: cycle.id,
        rewardTierId: tier.id,
        status: "claimed",
        claimedAt: now,
        deliveryStatus: "delivered_manual",
        idempotencyKey
      }
    });
    const rewardDelivery = await tx.rewardDelivery.create({
      data: {
        userId,
        status: "delivered",
        rewardType: "REWARD_BOX",
        rewardAmount: 1,
        deliveredAt: now,
        idempotencyKey: `reward_box_manual_reconcile:${claim.id}`
      }
    });
    const claimWithDelivery = await tx.userRewardTierClaim.update({
      where: {
        id: claim.id
      },
      data: {
        rewardDeliveryId: rewardDelivery.id
      }
    });

    await recordPaymentAudit(tx, {
      actorType: "system",
      eventType: "REWARD_TIER_MANUAL_RECONCILIATION",
      entityType: "user_reward_tier_claim",
      entityId: claim.id,
      userId,
      requestInfo,
      success: true,
      metadata: {
        tierCode: tier.code,
        cycleId: cycle.id,
        rewardDeliveryId: rewardDelivery.id,
        deliveryStatus: "delivered_manual",
        gameDeliveryDispatched: false
      }
    });

    const { shouldCompleteCycle, nextCycle } = await this.finalizeClaimCycleTx(tx, {
      userId,
      cycle,
      tier: { code: tier.code },
      now,
      requestInfo
    });

    return {
      claim: claimWithDelivery,
      rewardDelivery,
      shouldCompleteCycle,
      nextCycle
    };
  }

  async claimTier(input: ClaimInput) {
    const requestHash = hashRequest({
      scope: rewardTierClaimScope,
      userId: input.userId,
      method: input.requestInfo.method ?? "POST",
      path: input.requestInfo.path ?? `/api/rewards/tiers/${input.tierCode}/claim`,
      body: input.body,
      tierCode: input.tierCode
    });
    const existingIdempotency = await prisma.idempotencyKey.findUnique({
      where: {
        scope_key: {
          scope: rewardTierClaimScope,
          key: input.idempotencyKey
        }
      }
    });

    if (existingIdempotency) {
      if (
        existingIdempotency.userId !== input.userId ||
        existingIdempotency.requestHash !== requestHash
      ) {
        await recordPaymentAudit(prisma, {
          actorType: "user",
          actorId: input.userId,
          eventType: "REWARD_TIER_CLAIM_IDEMPOTENCY_CONFLICT",
          entityType: "idempotency_key",
          entityId: existingIdempotency.id,
          userId: input.userId,
          idempotencyKey: input.idempotencyKey,
          requestInfo: input.requestInfo,
          success: false,
          reason: "request_hash_mismatch"
        });
        throw new AppError(409, "CONFLICT", "Idempotency-Key reutilizada com dados diferentes.");
      }

      if (
        existingIdempotency.status === "succeeded" &&
        existingIdempotency.responseStatus &&
        isClaimResponse(existingIdempotency.responseBody)
      ) {
        await recordPaymentAudit(prisma, {
          actorType: "user",
          actorId: input.userId,
          eventType: "REWARD_TIER_CLAIM_REPLAY_IGNORED",
          entityType: "idempotency_key",
          entityId: existingIdempotency.id,
          userId: input.userId,
          idempotencyKey: input.idempotencyKey,
          requestInfo: input.requestInfo,
          success: true,
          reason: "same_request_replayed"
        });

        return {
          statusCode: existingIdempotency.responseStatus,
          body: existingIdempotency.responseBody
        };
      }

      throw new AppError(409, "CONFLICT", "Resgate ainda esta em processamento.");
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const idempotency = await tx.idempotencyKey.create({
          data: {
            scope: rewardTierClaimScope,
            key: input.idempotencyKey,
            userId: input.userId,
            requestMethod: input.requestInfo.method ?? "POST",
            requestPath:
              input.requestInfo.path ?? `/api/rewards/tiers/${input.tierCode}/claim`,
            requestHash,
            status: "processing",
            lockedUntil: addMinutes(now, 5),
            expiresAt: addHours(now, 24)
          }
        });
        let cycle = await this.getOrCreateActiveCycleTx(tx, input.userId);

        // Serialize all claims for this user's cycle: locking the cycle row makes
        // the eligibility read and the cycle-completion counting consistent against
        // concurrent claims and concurrent payment progress increments.
        await tx.$queryRaw`SELECT "id" FROM "user_reward_cycles" WHERE "id" = ${cycle.id}::uuid FOR UPDATE`;
        cycle = await tx.userRewardCycle.findUniqueOrThrow({ where: { id: cycle.id } });

        // Defense in depth: the controller already blocks blocked/unverified users,
        // but re-check inside the atomic claim so a box can never be granted to a
        // blocked or unverified account.
        const claimingUser = await tx.user.findUnique({
          where: { id: input.userId },
          select: { status: true, emailVerifiedAt: true }
        });

        if (!claimingUser || claimingUser.status === "suspended" || claimingUser.status === "deleted") {
          await recordPaymentAudit(tx, {
            actorType: "user",
            actorId: input.userId,
            eventType: "REWARD_TIER_CLAIM_REJECTED_USER_STATUS",
            entityType: "user",
            entityId: input.userId,
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
            requestInfo: input.requestInfo,
            success: false,
            reason: "user_blocked_or_deleted"
          });
          throw new AppError(403, "FORBIDDEN", "Conta indisponivel para resgate.");
        }

        if (env.EMAIL_REQUIRE_VERIFIED && !claimingUser.emailVerifiedAt) {
          await recordPaymentAudit(tx, {
            actorType: "user",
            actorId: input.userId,
            eventType: "REWARD_TIER_CLAIM_REJECTED_EMAIL_NOT_VERIFIED",
            entityType: "user",
            entityId: input.userId,
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
            requestInfo: input.requestInfo,
            success: false,
            reason: "email_not_verified"
          });
          throw new AppError(403, "EMAIL_NOT_VERIFIED", "Confirme seu e-mail antes de resgatar.");
        }

        const tier = await tx.rewardTier.findFirst({
          where: {
            code: input.tierCode,
            isActive: true
          },
          include: {
            items: {
              orderBy: {
                displayOrder: "asc"
              },
              select: {
                itemName: true,
                itemDescription: true,
                gameItemId: true,
                quantity: true,
                displayOrder: true
              }
            }
          }
        });

        if (!tier) {
          await recordPaymentAudit(tx, {
            actorType: "user",
            actorId: input.userId,
            eventType: "REWARD_TIER_CLAIM_REJECTED_NOT_FOUND",
            entityType: "reward_tier",
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
            requestInfo: input.requestInfo,
            success: false,
            reason: "tier_not_found"
          });
          throw new AppError(404, "NOT_FOUND", "Rank nao encontrado.");
        }

        if (cycle.accumulatedUp < tier.requiredUpTotal) {
          await recordPaymentAudit(tx, {
            actorType: "user",
            actorId: input.userId,
            eventType: "REWARD_TIER_CLAIM_REJECTED_NOT_ELIGIBLE",
            entityType: "reward_tier",
            entityId: tier.id,
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
            requestInfo: input.requestInfo,
            success: false,
            reason: "insufficient_accumulated_up",
            metadata: {
              accumulatedUp: cycle.accumulatedUp,
              requiredUpTotal: tier.requiredUpTotal
            }
          });
          throw new AppError(409, "CONFLICT", "Progresso insuficiente para este rank.");
        }

        if (!tier.boxGameItemId) {
          await recordPaymentAudit(tx, {
            actorType: "user",
            actorId: input.userId,
            eventType: "REWARD_TIER_CLAIM_REJECTED_MISSING_BOX_ITEM_ID",
            entityType: "reward_tier",
            entityId: tier.id,
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
            requestInfo: input.requestInfo,
            success: false,
            reason: "missing_box_game_item_id",
            metadata: {
              tierCode: tier.code
            }
          });
          throw new AppError(409, "CONFLICT", "Recompensa indisponivel no momento.");
        }

        const existingClaim = await tx.userRewardTierClaim.findUnique({
          where: {
            userRewardCycleId_rewardTierId: {
              userRewardCycleId: cycle.id,
              rewardTierId: tier.id
            }
          }
        });

        if (existingClaim) {
          await recordPaymentAudit(tx, {
            actorType: "user",
            actorId: input.userId,
            eventType: "REWARD_TIER_CLAIM_REJECTED_ALREADY_CLAIMED",
            entityType: "reward_tier",
            entityId: tier.id,
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
            requestInfo: input.requestInfo,
            success: false,
            reason: "already_claimed"
          });
          throw new AppError(409, "CONFLICT", "Rank ja resgatado neste ciclo.");
        }

        const {
          claim: claimWithDelivery,
          rewardDelivery,
          gameDelivery,
          shouldCompleteCycle,
          nextCycle
        } = await this.createTierClaimWithDeliveryTx(tx, {
          userId: input.userId,
          cycle,
          tier: {
            id: tier.id,
            code: tier.code,
            boxGameItemId: tier.boxGameItemId
          },
          idempotencyKey: input.idempotencyKey,
          requestInfo: input.requestInfo,
          now
        });

        const responseBody = {
          claim: {
            id: claimWithDelivery.id,
            status: claimWithDelivery.status,
            deliveryStatus: claimWithDelivery.deliveryStatus,
            claimedAt: claimWithDelivery.claimedAt?.toISOString() ?? null
          },
          tier: toPublicTier(tier),
          cycle: {
            cycleNumber: cycle.cycleNumber,
            accumulatedUp: cycle.accumulatedUp,
            status: shouldCompleteCycle ? "completed" : cycle.status
          },
          gameDelivery: {
            id: gameDelivery.id,
            type: gameDelivery.type,
            status: gameDelivery.status,
            rewardDeliveryId: gameDelivery.rewardDeliveryId
          },
          nextCycle
        };

        await recordPaymentAudit(tx, {
          actorType: "user",
          actorId: input.userId,
          eventType: "REWARD_TIER_CLAIM_CREATED",
          entityType: "reward_tier",
          entityId: tier.id,
          userId: input.userId,
          idempotencyKey: input.idempotencyKey,
          requestInfo: input.requestInfo,
          success: true,
          metadata: {
            claimId: claimWithDelivery.id,
            cycleId: cycle.id,
            gameDeliveryId: gameDelivery.id,
            rewardDeliveryId: rewardDelivery.id
          }
        });
        await tx.idempotencyKey.update({
          where: {
            id: idempotency.id
          },
          data: {
            status: "succeeded",
            responseStatus: 201,
            responseBody,
            lockedUntil: null
          }
        });

        return {
          statusCode: 201,
          body: responseBody,
          gameDelivery
        };
      });

      if (result.gameDelivery.status === "pending") {
        await gameDeliveryService.processDeliveryById(result.gameDelivery.id, input.requestInfo);
      }

      return {
        statusCode: result.statusCode,
        body: result.body
      };
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === "P2002"
      ) {
        throw new AppError(409, "CONFLICT", "Conflito ao registrar resgate.");
      }

      throw error;
    }
  }

  // Reconciliação manual de um rank pela ferramenta administrativa
  // (POST /admin/rewards/grant-tier). AÇÃO ÚNICA: marca o tier como JÁ RESGATADO (cria claim +
  // rewardDelivery no estado terminal de "entregue manualmente", via createReconciliationClaimTx)
  // SEM disparar entrega real no jogo — sem GameDelivery, sem createRewardBoxDeliveryTx, sem
  // processDeliveryById. Usada quando o admin já entregou os itens por fora (credit-ap/send-item)
  // e precisa apenas alinhar o site, impedindo resgate duplicado. NÃO mexe em accumulatedUp
  // (progresso é responsabilidade do adminSetProgress). Mantém as mesmas guardas do resgate do
  // usuário (conta suspensa/deletada e e-mail não verificado bloqueiam). Continua disparando a
  // conclusão de ciclo (rollover) se este for o último tier pendente, pois isso é dirigido por
  // CLAIMS. Trava a linha do ciclo (FOR UPDATE), igual ao claim/reset individual. A auditoria da
  // AÇÃO administrativa (ADMIN_REWARD_GRANT_TIER, sucesso/falha) fica no controller.
  async adminGrantTier(input: {
    userId: string;
    tierCode: string;
    requestInfo?: AuditRequestInfo;
  }) {
    const now = new Date();

    try {
      const result = await prisma.$transaction(async (tx) => {
        let cycle = await this.getOrCreateActiveCycleTx(tx, input.userId);

        // Mesma trava do claim/reset individual: serializa contra progresso/claim concorrentes.
        await tx.$queryRaw`SELECT "id" FROM "user_reward_cycles" WHERE "id" = ${cycle.id}::uuid FOR UPDATE`;
        cycle = await tx.userRewardCycle.findUniqueOrThrow({ where: { id: cycle.id } });

        const tier = await tx.rewardTier.findFirst({
          where: {
            code: input.tierCode,
            isActive: true
          }
        });

        if (!tier) {
          throw new AppError(404, "NOT_FOUND", "Rank nao encontrado.");
        }

        // Mesmas guardas do resgate do usuário: nunca marca resgate em conta suspensa/deletada
        // ou com e-mail não verificado (quando EMAIL_REQUIRE_VERIFIED).
        const grantUser = await tx.user.findUnique({
          where: { id: input.userId },
          select: { status: true, emailVerifiedAt: true }
        });

        if (!grantUser || grantUser.status === "suspended" || grantUser.status === "deleted") {
          throw new AppError(403, "FORBIDDEN", "Conta indisponivel para resgate.");
        }

        if (env.EMAIL_REQUIRE_VERIFIED && !grantUser.emailVerifiedAt) {
          throw new AppError(403, "EMAIL_NOT_VERIFIED", "Usuario com e-mail nao verificado.");
        }

        const existingClaim = await tx.userRewardTierClaim.findUnique({
          where: {
            userRewardCycleId_rewardTierId: {
              userRewardCycleId: cycle.id,
              rewardTierId: tier.id
            }
          }
        });

        if (existingClaim) {
          throw new AppError(409, "CONFLICT", "Rank ja resgatado neste ciclo.");
        }

        const { shouldCompleteCycle } = await this.createReconciliationClaimTx(tx, {
          userId: input.userId,
          cycle,
          tier: {
            id: tier.id,
            code: tier.code
          },
          // Determinística: idempotente contra replay do mesmo grant; o
          // @@unique([userRewardCycleId, rewardTierId]) já barra claim duplicado.
          idempotencyKey: `admin-grant:${cycle.id}:${tier.id}`,
          requestInfo: input.requestInfo,
          now
        });

        return {
          cycleNumber: cycle.cycleNumber,
          accumulatedUp: cycle.accumulatedUp,
          tierCode: tier.code,
          cycleCompleted: shouldCompleteCycle
        };
      });

      // Sem entrega no jogo: a caixa já foi entregue manualmente por fora. Apenas alinhamos o site.
      return {
        cycleNumber: result.cycleNumber,
        accumulatedUp: result.accumulatedUp,
        tierCode: result.tierCode,
        cycleCompleted: result.cycleCompleted,
        deliveryStatus: "delivered_manual" as const
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError(409, "CONFLICT", "Conflito ao registrar concessao.");
      }

      throw error;
    }
  }

  // Ajuste manual do progresso (ferramenta administrativa): SOMA amount ao accumulatedUp do
  // ciclo ATIVO (aditivo — amount pode ser negativo), com PISO em 0 (nunca fica negativo —
  // mesmo padrao Math.max(...,0) do ajuste de prestigio). Reconcilia o progresso do site com
  // recargas feitas fora do fluxo automatico. NAO cria claim, NAO entrega, NAO dispara
  // conclusao: a conclusao de ciclo e dirigida por CLAIMS, nunca por accumulatedUp. Trava a
  // linha do ciclo (FOR UPDATE), igual ao grant/reset, para consistencia contra progresso/claim
  // concorrente. Retorna o valor anterior e o novo para o operador conferir.
  async adminSetProgress(input: {
    userId: string;
    amount: number;
    requestInfo?: AuditRequestInfo;
  }) {
    return prisma.$transaction(async (tx) => {
      let cycle = await this.getOrCreateActiveCycleTx(tx, input.userId);

      // Mesma trava do claim/grant/reset: serializa contra progresso/claim concorrentes.
      await tx.$queryRaw`SELECT "id" FROM "user_reward_cycles" WHERE "id" = ${cycle.id}::uuid FOR UPDATE`;
      cycle = await tx.userRewardCycle.findUniqueOrThrow({ where: { id: cycle.id } });

      const previousAccumulatedUp = cycle.accumulatedUp;
      // Piso em 0: um amount negativo grande nunca leva o accumulatedUp abaixo de zero.
      const targetAccumulatedUp = Math.max(previousAccumulatedUp + input.amount, 0);
      const floored = previousAccumulatedUp + input.amount < 0;
      const changed = previousAccumulatedUp !== targetAccumulatedUp;

      if (changed) {
        cycle = await tx.userRewardCycle.update({
          where: { id: cycle.id },
          data: { accumulatedUp: targetAccumulatedUp }
        });
      }

      await recordPaymentAudit(tx, {
        actorType: "admin_future",
        eventType: "ADMIN_REWARD_PROGRESS_SET",
        entityType: "user_reward_cycle",
        entityId: cycle.id,
        userId: input.userId,
        requestInfo: input.requestInfo,
        success: true,
        metadata: {
          amount: input.amount,
          previousAccumulatedUp,
          newAccumulatedUp: cycle.accumulatedUp,
          floored,
          changed,
          cycleNumber: cycle.cycleNumber
        }
      });

      return {
        cycleNumber: cycle.cycleNumber,
        previousAccumulatedUp,
        newAccumulatedUp: cycle.accumulatedUp,
        floored,
        changed
      };
    });
  }

  // Reset em massa (ferramenta administrativa): encerra TODOS os ciclos ativos e
  // abre um novo ciclo zerado para cada usuario afetado. SEM carry-over — inicia um
  // novo ciclo mensal do zero, inclusive para quem tinha pontos de sobra. Operacao
  // irreversivel; o guard de confirmationCode fica na camada do controller.
  async resetAllActiveCycles(input: {
    adminUserId: string;
    requestInfo: AuditRequestInfo;
  }) {
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const activeCycles = await tx.userRewardCycle.findMany({
        where: {
          status: "active"
        },
        select: {
          id: true,
          userId: true,
          cycleNumber: true
        }
      });

      if (activeCycles.length > 0) {
        await tx.userRewardCycle.updateMany({
          where: {
            id: {
              in: activeCycles.map((cycle) => cycle.id)
            }
          },
          data: {
            status: "completed",
            completedAt: now,
            resetAt: now
          }
        });

        await tx.userRewardCycle.createMany({
          data: activeCycles.map((cycle) => ({
            userId: cycle.userId,
            cycleNumber: cycle.cycleNumber + 1,
            status: "active",
            accumulatedUp: 0,
            startedAt: now
          }))
        });
      }

      await recordPaymentAudit(tx, {
        actorType: "admin_future",
        actorId: input.adminUserId,
        eventType: "REWARD_CYCLE_MASS_RESET",
        entityType: "user_reward_cycle",
        userId: null,
        requestInfo: input.requestInfo,
        success: true,
        metadata: {
          affectedCycles: activeCycles.length,
          resetAt: now.toISOString()
        }
      });

      return {
        affectedUsers: activeCycles.length
      };
    });
  }

  // Reset individual (ferramenta administrativa): encerra o ciclo ATIVO de UM usuario e
  // abre o proximo PRESERVANDO a sobra (carry-over) — mesmo calculo do reset automatico
  // quando alguem completa todos os ranks sozinho (calculateRewardCycleCarryOver contra o
  // requiredUpTotal do ultimo tier ativo). Difere do reset em massa, que zera tudo. A
  // auditoria da ACAO administrativa (sucesso/falha) fica no controller, no mesmo padrao
  // de credit-ap/send-item. Se o usuario nao tiver ciclo ativo, apenas garante um ativo
  // zerado (nada a encerrar). Trava a linha do ciclo (FOR UPDATE), igual ao claim, para
  // consistencia contra progresso/claim concorrente.
  async resetUserActiveCycle(input: { userId: string; requestInfo?: AuditRequestInfo }) {
    const now = new Date();

    return prisma.$transaction(async (tx) => {
      const activeCycle = await tx.userRewardCycle.findFirst({
        where: {
          userId: input.userId,
          status: "active"
        },
        orderBy: {
          cycleNumber: "desc"
        }
      });

      if (!activeCycle) {
        const created = await this.getOrCreateActiveCycleTx(tx, input.userId);

        return {
          previousCycleNumber: null as number | null,
          nextCycleNumber: created.cycleNumber,
          accumulatedUp: 0,
          carryOverUp: 0
        };
      }

      // Serializa contra claims/progresso concorrentes do mesmo ciclo (mesma trava do claim).
      await tx.$queryRaw`SELECT "id" FROM "user_reward_cycles" WHERE "id" = ${activeCycle.id}::uuid FOR UPDATE`;
      const cycle = await tx.userRewardCycle.findUniqueOrThrow({ where: { id: activeCycle.id } });

      const lastTier = await tx.rewardTier.findFirst({
        where: {
          isActive: true
        },
        orderBy: {
          displayOrder: "desc"
        }
      });
      const finalThreshold = lastTier?.requiredUpTotal ?? 0;
      const carryOverUp = calculateRewardCycleCarryOver(cycle.accumulatedUp, finalThreshold);

      await tx.userRewardCycle.update({
        where: {
          id: cycle.id
        },
        data: {
          status: "completed",
          completedAt: now,
          resetAt: now
        }
      });
      const createdNextCycle = await tx.userRewardCycle.create({
        data: {
          userId: input.userId,
          cycleNumber: cycle.cycleNumber + 1,
          status: "active",
          accumulatedUp: carryOverUp,
          startedAt: now
        }
      });

      // Audit de dominio do rollover, mesmo padrao emitido no reset automatico (claimTier):
      // registra o novo ciclo e a sobra transportada. A auditoria da ACAO administrativa
      // (ADMIN_REWARD_SINGLE_RESET, sucesso/falha) fica no controller, em paralelo a este.
      await recordPaymentAudit(tx, {
        actorType: "system",
        eventType: "REWARD_CYCLE_ROLLOVER_CARRY_OVER",
        entityType: "user_reward_cycle",
        entityId: createdNextCycle.id,
        userId: input.userId,
        requestInfo: input.requestInfo,
        success: true,
        metadata: {
          previousCycleId: cycle.id,
          sourceCycleId: cycle.id,
          accumulatedUp: cycle.accumulatedUp,
          finalThreshold,
          carryOverUp,
          reason: "cycle_rollover_carry_over"
        }
      });

      return {
        previousCycleNumber: cycle.cycleNumber,
        nextCycleNumber: createdNextCycle.cycleNumber,
        accumulatedUp: cycle.accumulatedUp,
        carryOverUp
      };
    });
  }

  private async getOrCreateActiveCycleTx(tx: RewardTx, userId: string) {
    const activeCycle = await tx.userRewardCycle.findFirst({
      where: {
        userId,
        status: "active"
      }
    });

    if (activeCycle) {
      return activeCycle;
    }

    const lastCycle = await tx.userRewardCycle.findFirst({
      where: {
        userId
      },
      orderBy: {
        cycleNumber: "desc"
      }
    });
    const cycle = await tx.userRewardCycle.create({
      data: {
        userId,
        cycleNumber: (lastCycle?.cycleNumber ?? 0) + 1,
        status: "active",
        accumulatedUp: 0,
        startedAt: new Date()
      }
    });

    await recordPaymentAudit(tx, {
      actorType: "system",
      eventType: "REWARD_CYCLE_CREATED",
      entityType: "user_reward_cycle",
      entityId: cycle.id,
      userId,
      success: true,
      metadata: {
        cycleNumber: cycle.cycleNumber
      }
    });

    return cycle;
  }
}

export const userRewardCycleService = new UserRewardCycleService();
