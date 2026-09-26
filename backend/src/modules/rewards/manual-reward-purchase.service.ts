import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { normalizeEmail } from "../../utils/normalize-email.js";
import { AppError } from "../../utils/safe-error.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { hashRequest } from "../idempotency/idempotency.utils.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { userRewardCycleService } from "./reward-cycle.service.js";

const MANUAL_PURCHASE_SOURCE = "manual_external_purchase";

function normalizeReference(value: string) {
  // Fail closed against accidental duplicate casing/spacing of the same provider reference.
  return value.trim().toUpperCase();
}

function purchaseIdempotencyKey(externalReference: string) {
  return `manual_reward_purchase:${hashRequest({
    source: MANUAL_PURCHASE_SOURCE,
    externalReference
  })}`;
}

export type ManualRewardPurchaseUser = {
  id: string;
  name: string;
  email: string;
  status: string;
  emailVerified: boolean;
  gameLogin: string | null;
  currentPoints: number;
  cycleNumber: number | null;
};

export class ManualRewardPurchaseService {
  async findUser(search: string): Promise<ManualRewardPurchaseUser> {
    const query = search.trim();
    const emailNormalized = query.includes("@") ? normalizeEmail(query) : null;

    const user = emailNormalized
      ? await prisma.user.findUnique({
          where: { emailNormalized },
          include: {
            gameAccounts: {
              where: { status: "linked" },
              orderBy: { createdAt: "asc" },
              take: 1
            },
            rewardCycles: {
              where: { status: "active" },
              orderBy: { cycleNumber: "desc" },
              take: 1
            }
          }
        })
      : await prisma.user.findFirst({
          where: {
            OR: [
              { name: { equals: query, mode: "insensitive" } },
              {
                gameAccounts: {
                  some: { gameLogin: { equals: query, mode: "insensitive" } }
                }
              }
            ]
          },
          include: {
            gameAccounts: {
              where: { status: "linked" },
              orderBy: { createdAt: "asc" },
              take: 1
            },
            rewardCycles: {
              where: { status: "active" },
              orderBy: { cycleNumber: "desc" },
              take: 1
            }
          }
        });

    if (!user) {
      throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");
    }

    const activeCycle = user.rewardCycles[0] ?? null;
    return {
      id: user.id,
      name: user.name,
      email: user.email,
      status: user.status,
      emailVerified: Boolean(user.emailVerifiedAt),
      gameLogin: user.gameAccounts[0]?.gameLogin ?? null,
      currentPoints: activeCycle?.accumulatedUp ?? 0,
      cycleNumber: activeCycle?.cycleNumber ?? null
    };
  }

  async create(input: {
    userId: string;
    amount: number;
    externalReference: string;
    confirmationText: string;
    actorId: string | null;
    requestInfo: AuditRequestInfo;
  }) {
    const externalReference = normalizeReference(input.externalReference);
    const idempotencyKey = purchaseIdempotencyKey(externalReference);

    const execute = async () => {
      return prisma.$transaction(async (tx) => {
        const user = await tx.user.findUnique({
          where: { id: input.userId },
          include: {
            gameAccounts: {
              where: { status: "linked" },
              orderBy: { createdAt: "asc" },
              take: 1
            }
          }
        });

        if (!user || user.status === "suspended" || user.status === "deleted") {
          throw new AppError(403, "FORBIDDEN", "Conta indisponivel para recarga.");
        }
        if (user.status !== "active") {
          throw new AppError(409, "CONFLICT", "Conta ainda nao esta ativa.");
        }
        if (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerifiedAt) {
          throw new AppError(403, "EMAIL_NOT_VERIFIED", "Usuario com e-mail nao verificado.");
        }

        const gameLogin = user.gameAccounts[0]?.gameLogin ?? null;
        if (!gameLogin) {
          throw new AppError(409, "GAME_ACCOUNT_NOT_LINKED", "Conta do jogo vinculada nao encontrada.");
        }
        if (input.confirmationText.trim() !== gameLogin) {
          throw new AppError(403, "FORBIDDEN", "Confirmacao do login do jogo nao confere.");
        }

        const existing = await tx.walletTransaction.findUnique({
          where: { idempotencyKey }
        });

        if (existing) {
          if (
            existing.userId !== input.userId ||
            existing.amount !== input.amount ||
            existing.sourceType !== MANUAL_PURCHASE_SOURCE ||
            existing.sourceId !== externalReference
          ) {
            throw new AppError(
              409,
              "CONFLICT",
              "Referencia externa ja utilizada por outra operacao."
            );
          }

          return {
            replay: true,
            user,
            gameLogin,
            walletTransaction: existing,
            externalReference
          };
        }

        const now = new Date();
        let activeCycle = await tx.userRewardCycle.findFirst({
          where: { userId: input.userId, status: "active" },
          orderBy: { cycleNumber: "desc" }
        });
        const previousPoints = activeCycle?.accumulatedUp ?? 0;

        const walletTransaction = await tx.walletTransaction.create({
          data: {
            userId: input.userId,
            type: "credit_purchase",
            status: "posted",
            amount: input.amount,
            currencyType: "AP",
            sourceType: MANUAL_PURCHASE_SOURCE,
            sourceId: externalReference,
            idempotencyKey,
            description: "Recarga manual externa com credito de Royal Coin e progresso da Escala.",
            postedAt: now
          }
        });

        const rewardDelivery = await tx.rewardDelivery.create({
          data: {
            userId: input.userId,
            walletTransactionId: walletTransaction.id,
            status: "pending",
            rewardType: "AP",
            rewardAmount: input.amount,
            idempotencyKey: `manual_reward_delivery:${walletTransaction.id}`
          }
        });

        await tx.walletTransaction.update({
          where: { id: walletTransaction.id },
          data: { rewardDeliveryId: rewardDelivery.id }
        });

        const progress = await userRewardCycleService.addProgressFromPaymentTx(tx, {
          userId: input.userId,
          walletTransactionId: walletTransaction.id,
          amountUp: input.amount,
          sourceType: MANUAL_PURCHASE_SOURCE,
          sourceId: externalReference,
          requestInfo: input.requestInfo
        });

        activeCycle = await tx.userRewardCycle.findUniqueOrThrow({
          where: { id: progress.event.userRewardCycleId }
        });

        const gameDelivery = await gameDeliveryService.createManualCreditApDeliveryTx(tx, {
          userId: input.userId,
          rewardDeliveryId: rewardDelivery.id,
          apAmount: input.amount,
          sourceId: walletTransaction.id,
          requestInfo: input.requestInfo
        });

        await recordPaymentAudit(tx, {
          actorType: "admin_future",
          actorId: input.actorId,
          eventType: "ADMIN_MANUAL_REWARD_PURCHASE",
          entityType: "wallet_transaction",
          entityId: walletTransaction.id,
          userId: input.userId,
          rewardDeliveryId: rewardDelivery.id,
          walletTransactionId: walletTransaction.id,
          idempotencyKey,
          requestInfo: input.requestInfo,
          success: true,
          metadata: {
            source: MANUAL_PURCHASE_SOURCE,
            amount: input.amount,
            previousAccumulatedUp: previousPoints,
            newAccumulatedUp: activeCycle.accumulatedUp,
            cycleNumber: activeCycle.cycleNumber,
            gameDeliveryId: gameDelivery.id,
            gameLogin
          }
        });

        return {
          replay: false,
          user,
          gameLogin,
          walletTransaction,
          rewardDelivery,
          gameDelivery,
          previousPoints,
          newPoints: activeCycle.accumulatedUp,
          cycleNumber: activeCycle.cycleNumber,
          externalReference
        };
      });
    };

    let result: Awaited<ReturnType<typeof execute>>;
    try {
      result = await execute();
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const existing = await prisma.walletTransaction.findUnique({
          where: { idempotencyKey }
        });
        if (
          existing &&
          existing.userId === input.userId &&
          existing.amount === input.amount &&
          existing.sourceType === MANUAL_PURCHASE_SOURCE &&
          existing.sourceId === externalReference
        ) {
          const user = await prisma.user.findUniqueOrThrow({
            where: { id: input.userId },
            include: {
              gameAccounts: {
                where: { status: "linked" },
                orderBy: { createdAt: "asc" },
                take: 1
              }
            }
          });
          result = {
            replay: true,
            user,
            gameLogin: user.gameAccounts[0]?.gameLogin ?? "",
            walletTransaction: existing,
            externalReference
          };
        } else {
          throw new AppError(409, "CONFLICT", "Referencia externa ja utilizada.");
        }
      } else {
        throw error;
      }
    }

    const walletId = result.walletTransaction.id;
    const rewardDelivery = "rewardDelivery" in result
      ? result.rewardDelivery
      : await prisma.rewardDelivery.findFirst({
          where: { walletTransactionId: walletId }
        });
    let gameDelivery = rewardDelivery
      ? await prisma.gameDelivery.findFirst({ where: { rewardDeliveryId: rewardDelivery.id } })
      : null;

    if (gameDelivery && (gameDelivery.status === "pending" || gameDelivery.status === "failed")) {
      gameDelivery = await gameDeliveryService.processDeliveryById(
        gameDelivery.id,
        input.requestInfo
      );
    }

    const activeCycle = await prisma.userRewardCycle.findFirst({
      where: { userId: input.userId, status: "active" },
      orderBy: { cycleNumber: "desc" }
    });

    return {
      ok: true as const,
      replay: result.replay,
      userId: input.userId,
      userName: result.user.name,
      email: result.user.email,
      gameLogin: result.gameLogin,
      amount: input.amount,
      externalReference,
      currentPoints: activeCycle?.accumulatedUp ?? 0,
      cycleNumber: activeCycle?.cycleNumber ?? null,
      gameDeliveryId: gameDelivery?.id ?? null,
      gameDeliveryStatus: gameDelivery?.status ?? "missing"
    };
  }
}

export const manualRewardPurchaseService = new ManualRewardPurchaseService();
