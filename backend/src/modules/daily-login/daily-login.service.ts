import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import {
  DAILY_LOGIN_TOTAL_DAYS,
  applyDailyVisitProgress,
  assertDailyLoginDay,
  fromDatabaseDate,
  getDailyLoginRewardState,
  getSaoPauloDateKey,
  hasDailyLoginDiscordRequirement,
  toDatabaseDate
} from "./daily-login.logic.js";
import { ensureCurrentDailyLoginSeasonTx } from "./daily-login.seasons.js";

type DailyLoginTx = Prisma.TransactionClient;

type DailyLoginRewardState = "CLAIMED" | "AVAILABLE" | "LOCKED";

type DailyLoginStatus = {
  season: {
    id: string;
    year: number;
    month: number;
    startsAt: string;
    endsAt: string;
  };
  progress: {
    currentDay: number;
    lastVisitDate: string | null;
    totalDays: number;
  };
  requirements: {
    discordLinked: boolean;
  };
  rewards: Array<{
    day: number;
    itemId: number;
    quantity: number;
    name: string;
    iconUrl: string | null;
    state: DailyLoginRewardState;
    claimedAt: string | null;
  }>;
};

type ClaimDailyRewardInput = {
  userId: string;
  day: number;
  idempotencyKey: string;
  requestInfo: AuditRequestInfo;
};

function itemIconUrl(iconName: string | null | undefined) {
  return iconName ? `/icons/${iconName}.png` : null;
}

export class DailyLoginService {
  async registerVisit(userId: string) {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      const season = await this.resolveActiveSeasonTx(tx, now);
      let cycle = await this.getOrCreateCycleTx(tx, userId, season.id);

      await tx.$queryRaw`SELECT "id" FROM "daily_login_cycles" WHERE "id" = ${cycle.id}::uuid FOR UPDATE`;
      cycle = await tx.dailyLoginCycle.findUniqueOrThrow({ where: { id: cycle.id } });

      const todayKey = getSaoPauloDateKey(now);
      const result = applyDailyVisitProgress({
        currentDay: cycle.currentDay,
        lastVisitDateKey: fromDatabaseDate(cycle.lastVisitDate),
        todayKey
      });

      if (result.advanced || fromDatabaseDate(cycle.lastVisitDate) !== todayKey) {
        cycle = await tx.dailyLoginCycle.update({
          where: {
            id: cycle.id
          },
          data: {
            currentDay: result.currentDay,
            lastVisitDate: toDatabaseDate(todayKey)
          }
        });

        if (result.advanced) {
          await recordPaymentAudit(tx, {
            actorType: "system",
            eventType: "DAILY_LOGIN_VISIT_REGISTERED",
            entityType: "daily_login_cycle",
            entityId: cycle.id,
            userId,
            success: true,
            metadata: {
              seasonId: season.id,
              currentDay: cycle.currentDay,
              visitDate: todayKey
            }
          });
        }
      }

      return this.buildStatusTx(tx, userId, season, cycle);
    });
  }

  async getStatus(userId: string) {
    return prisma.$transaction(async (tx) => {
      const season = await this.resolveActiveSeasonTx(tx, new Date());
      const cycle = await this.getOrCreateCycleTx(tx, userId, season.id);

      return this.buildStatusTx(tx, userId, season, cycle);
    });
  }

  async claimReward(input: ClaimDailyRewardInput) {
    if (!assertDailyLoginDay(input.day)) {
      throw new AppError(400, "BAD_REQUEST", "Dia de recompensa invalido.");
    }

    try {
      const result = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const season = await this.resolveActiveSeasonTx(tx, now);
        let cycle = await this.getOrCreateCycleTx(tx, input.userId, season.id);

        await tx.$queryRaw`SELECT "id" FROM "daily_login_cycles" WHERE "id" = ${cycle.id}::uuid FOR UPDATE`;
        cycle = await tx.dailyLoginCycle.findUniqueOrThrow({ where: { id: cycle.id } });

        const claimingUser = await tx.user.findUnique({
          where: { id: input.userId },
          select: { status: true, emailVerifiedAt: true, discordUserId: true }
        });

        if (!claimingUser || claimingUser.status === "suspended" || claimingUser.status === "deleted") {
          throw new AppError(403, "FORBIDDEN", "Conta indisponivel para resgate.");
        }

        if (env.EMAIL_REQUIRE_VERIFIED && !claimingUser.emailVerifiedAt) {
          throw new AppError(403, "EMAIL_NOT_VERIFIED", "Confirme seu e-mail antes de resgatar.");
        }

        if (!hasDailyLoginDiscordRequirement(claimingUser.discordUserId)) {
          throw new AppError(409, "DISCORD_NOT_LINKED", "Discord nao conectado.");
        }

        if (cycle.currentDay < input.day) {
          throw new AppError(409, "DAILY_LOGIN_REWARD_LOCKED", "Recompensa bloqueada.");
        }

        const existingClaim = await tx.dailyLoginClaim.findUnique({
          where: {
            cycleId_day: {
              cycleId: cycle.id,
              day: input.day
            }
          }
        });

        if (existingClaim) {
          throw new AppError(409, "DAILY_LOGIN_ALREADY_CLAIMED", "Recompensa ja resgatada.");
        }

        const linkedAccount = await gameDeliveryService.findLinkedGfAccountNameTx(tx, input.userId);

        if (!linkedAccount) {
          throw new AppError(
            409,
            "GAME_ACCOUNT_NOT_LINKED",
            "Conta do jogo vinculada nao encontrada."
          );
        }

        const reward = await tx.dailyLoginReward.findUnique({
          where: {
            seasonId_day: {
              seasonId: season.id,
              day: input.day
            }
          }
        });

        if (!reward || reward.rewardType !== "ITEM" || reward.quantity <= 0 || reward.itemId <= 0) {
          throw new AppError(
            409,
            "DAILY_LOGIN_REWARD_NOT_CONFIGURED",
            "Recompensa do Login Diario nao configurada."
          );
        }

        const claim = await tx.dailyLoginClaim.create({
          data: {
            userId: input.userId,
            cycleId: cycle.id,
            rewardId: reward.id,
            day: input.day,
            status: "delivery_pending",
            deliveryStatus: "pending_game_integration",
            claimedAt: now,
            idempotencyKey: input.idempotencyKey
          }
        });
        const rewardDelivery = await tx.rewardDelivery.create({
          data: {
            userId: input.userId,
            status: "pending",
            rewardType: "DAILY_LOGIN_ITEM",
            rewardAmount: reward.quantity,
            idempotencyKey: `daily_login_delivery:${claim.id}`
          }
        });
        const gameDelivery = await gameDeliveryService.createDailyLoginItemDeliveryTx(tx, {
          userId: input.userId,
          dailyLoginCycleId: cycle.id,
          rewardDeliveryId: rewardDelivery.id,
          dailyLoginClaimId: claim.id,
          day: input.day,
          itemId: reward.itemId,
          itemQuantity: reward.quantity,
          requestInfo: input.requestInfo
        });
        const claimWithDelivery = await tx.dailyLoginClaim.update({
          where: {
            id: claim.id
          },
          data: {
            rewardDeliveryId: rewardDelivery.id,
            gameDeliveryId: gameDelivery.id,
            deliveryStatus: gameDelivery.status === "failed" ? "failed" : "pending_game_integration"
          }
        });

        if (gameDelivery.status === "failed") {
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

        await recordPaymentAudit(tx, {
          actorType: "user",
          actorId: input.userId,
          eventType: "DAILY_LOGIN_CLAIM_CREATED",
          entityType: "daily_login_claim",
          entityId: claimWithDelivery.id,
          userId: input.userId,
          rewardDeliveryId: rewardDelivery.id,
          idempotencyKey: input.idempotencyKey,
          requestInfo: input.requestInfo,
          success: true,
          metadata: {
            seasonId: season.id,
            cycleId: cycle.id,
            day: input.day,
            itemId: reward.itemId,
            quantity: reward.quantity,
            gameDeliveryId: gameDelivery.id
          }
        });

        let nextCycle: typeof cycle | null = null;
        if (input.day === DAILY_LOGIN_TOTAL_DAYS) {
          const completedCycle = await tx.dailyLoginCycle.update({
            where: { id: cycle.id },
            data: { completedAt: now }
          });
          nextCycle = await tx.dailyLoginCycle.create({
            data: {
              userId: input.userId,
              seasonId: season.id,
              cycleNumber: completedCycle.cycleNumber + 1,
              currentDay: 1,
              lastVisitDate: toDatabaseDate(getSaoPauloDateKey(now))
            }
          });

          await recordPaymentAudit(tx, {
            actorType: "system",
            eventType: "DAILY_LOGIN_CYCLE_RESTARTED",
            entityType: "daily_login_cycle",
            entityId: nextCycle.id,
            userId: input.userId,
            success: true,
            metadata: {
              seasonId: season.id,
              completedCycleId: cycle.id,
              completedCycleNumber: completedCycle.cycleNumber,
              nextCycleNumber: nextCycle.cycleNumber,
              currentDay: nextCycle.currentDay
            }
          });
        }

        return {
          claim: claimWithDelivery,
          gameDelivery,
          cycleRestarted: Boolean(nextCycle)
        };
      });

      if (result.gameDelivery.status === "pending") {
        await gameDeliveryService.processDeliveryById(result.gameDelivery.id, input.requestInfo);
      }

      return {
        claim: {
          id: result.claim.id,
          day: result.claim.day,
          claimedAt: result.claim.claimedAt.toISOString()
        },
        cycleRestarted: result.cycleRestarted,
        status: await this.getStatus(input.userId)
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError(409, "DAILY_LOGIN_ALREADY_CLAIMED", "Recompensa ja resgatada.");
      }

      throw error;
    }
  }

  private async resolveActiveSeasonTx(tx: DailyLoginTx, now: Date) {
    return ensureCurrentDailyLoginSeasonTx(tx, now);
  }

  private async getOrCreateCycleTx(tx: DailyLoginTx, userId: string, seasonId: string) {
    // Serializa a descoberta/criacao do ciclo para que requisicoes concorrentes
    // nunca tentem abrir dois ciclos ativos para o mesmo usuario e temporada.
    await tx.$queryRaw`SELECT "id" FROM "users" WHERE "id" = ${userId}::uuid FOR UPDATE`;

    const activeCycle = await tx.dailyLoginCycle.findFirst({
      where: {
        userId,
        seasonId,
        completedAt: null
      },
      orderBy: { cycleNumber: "desc" }
    });

    if (activeCycle) return activeCycle;

    const latestCycle = await tx.dailyLoginCycle.findFirst({
      where: { userId, seasonId },
      orderBy: { cycleNumber: "desc" },
      select: { cycleNumber: true }
    });

    return tx.dailyLoginCycle.create({
      data: {
        userId,
        seasonId,
        cycleNumber: (latestCycle?.cycleNumber ?? 0) + 1,
        currentDay: 0
      }
    });
  }

  private async buildStatusTx(
    tx: DailyLoginTx,
    userId: string,
    season: {
      id: string;
      year: number;
      month: number;
      startsAt: Date;
      endsAt: Date;
    },
    cycle: {
      id: string;
      currentDay: number;
      lastVisitDate: Date | null;
    }
  ): Promise<DailyLoginStatus> {
    const rewards = await tx.dailyLoginReward.findMany({
      where: {
        seasonId: season.id
      },
      orderBy: {
        day: "asc"
      }
    });

    if (rewards.length !== DAILY_LOGIN_TOTAL_DAYS) {
      throw new AppError(409, "CONFLICT", "Temporada do Login Diario incompleta.");
    }

    const [claims, items, user] = await Promise.all([
      tx.dailyLoginClaim.findMany({
        where: {
          userId,
          cycleId: cycle.id
        },
        select: {
          day: true,
          claimedAt: true
        }
      }),
      tx.item.findMany({
        where: {
          id: {
            in: [...new Set(rewards.map((reward) => reward.itemId))]
          }
        },
        select: {
          id: true,
          name: true,
          iconName: true
        }
      }),
      tx.user.findUnique({
        where: { id: userId },
        select: { discordUserId: true }
      })
    ]);
    const claimsByDay = new Map(claims.map((claim) => [claim.day, claim]));
    const claimedDays = new Set(claims.map((claim) => claim.day));
    const itemsById = new Map(items.map((item) => [item.id, item]));

    return {
      season: {
        id: season.id,
        year: season.year,
        month: season.month,
        startsAt: season.startsAt.toISOString(),
        endsAt: season.endsAt.toISOString()
      },
      progress: {
        currentDay: cycle.currentDay,
        lastVisitDate: fromDatabaseDate(cycle.lastVisitDate),
        totalDays: DAILY_LOGIN_TOTAL_DAYS
      },
      requirements: {
        discordLinked: Boolean(user?.discordUserId)
      },
      rewards: rewards.map((reward) => {
        const claim = claimsByDay.get(reward.day);
        const item = itemsById.get(reward.itemId);

        return {
          day: reward.day,
          itemId: reward.itemId,
          quantity: reward.quantity,
          name: item?.name ?? `Item #${reward.itemId}`,
          iconUrl: itemIconUrl(item?.iconName),
          state: getDailyLoginRewardState(reward.day, cycle.currentDay, claimedDays),
          claimedAt: claim?.claimedAt.toISOString() ?? null
        };
      })
    };
  }
}

export const dailyLoginService = new DailyLoginService();
