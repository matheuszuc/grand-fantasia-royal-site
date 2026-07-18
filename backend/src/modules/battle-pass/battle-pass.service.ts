import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import type { ReplaceBattlePassRewardsBody } from "./battle-pass.schemas.js";
import {
  BATTLE_PASS_DAILY_XP_LIMIT,
  BATTLE_PASS_REWARD_TYPE_ITEM,
  BATTLE_PASS_SITE_VISIT_XP,
  BATTLE_PASS_TOTAL_LEVELS,
  BATTLE_PASS_TRACKS,
  BATTLE_PASS_XP_PER_LEVEL,
  BATTLE_PASS_XP_PER_QUEST,
  calculateBattlePassLevel,
  calculateBattlePassProgress,
  getBattlePassClaimBlockedReason,
  fromDatabaseDate,
  getBattlePassRewardState,
  getSaoPauloDateKey,
  getSaoPauloMonthRange,
  getSaoPauloYearMonth,
  hasBattlePassDiscordRequirement,
  isBattlePassLevel,
  toDatabaseDate,
  type BattlePassTrack
} from "./battle-pass.logic.js";

type BattlePassSeasonClient = Pick<
  Prisma.TransactionClient,
  "battlePassSeason" | "battlePassReward"
>;
type BattlePassTx = Prisma.TransactionClient;

type GrantBattlePassXpInput = {
  userId: string;
  source: "SITE_VISIT" | "QUEST" | "ADMIN_ADJUSTMENT";
  sourceReference: string;
  xpAmount: number;
  silentIfBlocked?: boolean;
};

type ClaimBattlePassRewardInput = {
  userId: string;
  level: number;
  track: BattlePassTrack;
  idempotencyKey: string;
  requestInfo: AuditRequestInfo;
};

type BattlePassSeasonWithRewards = {
  id: string;
  year: number;
  month: number;
  startsAt: Date;
  endsAt: Date;
  status: string;
  rewards: Array<{
    level: number;
    track: string;
    rewardType: string;
    itemId: number;
    quantity: number;
  }>;
};

type BattlePassRewardChange = {
  level: number;
  track: string;
  previous: {
    itemId: number;
    quantity: number;
  } | null;
  next: {
    itemId: number;
    quantity: number;
  };
};

type BattlePassAdminAuditData = {
  adminId: string | null;
  apiKeyId: string | null;
  scope: string | null;
  ip: string;
  userAgent: string | string[] | undefined;
  origin: string;
  path: string;
};

function itemIconUrl(iconName: string | null | undefined) {
  return iconName ? `/icons/${iconName}.png` : null;
}

function assertValidMonth(year: number, month: number) {
  if (!Number.isInteger(year) || !Number.isInteger(month) || month < 1 || month > 12) {
    throw new AppError(400, "BAD_REQUEST", "Mes do Passe de Batalha invalido.");
  }
}

function assertBattlePassTrack(track: string): asserts track is BattlePassTrack {
  if (!BATTLE_PASS_TRACKS.includes(track as BattlePassTrack)) {
    throw new AppError(400, "BAD_REQUEST", "Trilha do Passe invalida.");
  }
}

export async function ensureCurrentBattlePassSeasonTx(
  client: BattlePassSeasonClient,
  now = new Date()
) {
  const { year, month } = getSaoPauloYearMonth(now);
  return ensureBattlePassSeasonForYearMonthTx(client, year, month, "ACTIVE");
}

export async function ensureBattlePassSeasonForYearMonthTx(
  client: BattlePassSeasonClient,
  year: number,
  month: number,
  status = "ACTIVE"
) {
  assertValidMonth(year, month);
  const { startsAt, endsAt } = getSaoPauloMonthRange(year, month);

  return client.battlePassSeason.upsert({
    where: { year_month: { year, month } },
    update: {
      status,
      startsAt,
      endsAt
    },
    create: {
      year,
      month,
      status,
      startsAt,
      endsAt
    }
  });
}

export class BattlePassQuestProvider {
  async findNewCompletions() {
    // A integracao real depende da tabela e dos IDs oficiais das quests no banco do jogo.
    return [];
  }
}

export class BattlePassService {
  async getCurrentSeasonWithRewards() {
    return prisma.$transaction(async (tx) => {
      const season = await ensureCurrentBattlePassSeasonTx(tx);
      return this.findSeasonWithRewardsTx(tx, season.id);
    });
  }

  async replaceCurrentSeasonRewards(rewards: ReplaceBattlePassRewardsBody["rewards"]) {
    return prisma.$transaction(async (tx) => {
      const currentSeason = await ensureCurrentBattlePassSeasonTx(tx);
      const previousRewards = await tx.battlePassReward.findMany({
        where: { seasonId: currentSeason.id },
        select: { level: true, track: true, itemId: true, quantity: true }
      });
      const previousByKey = new Map(
        previousRewards.map((reward) => [`${reward.level}:${reward.track}`, reward])
      );

      await Promise.all(
        rewards.map((reward) =>
          tx.battlePassReward.upsert({
            where: {
              seasonId_level_track: {
                seasonId: currentSeason.id,
                level: reward.level,
                track: reward.track
              }
            },
            update: {
              rewardType: reward.rewardType,
              itemId: reward.itemId,
              quantity: reward.quantity
            },
            create: {
              seasonId: currentSeason.id,
              level: reward.level,
              track: reward.track,
              rewardType: reward.rewardType,
              itemId: reward.itemId,
              quantity: reward.quantity
            }
          })
        )
      );

      const season = await this.findSeasonWithRewardsTx(tx, currentSeason.id);
      const changes = rewards.map((reward) => {
        const previous = previousByKey.get(`${reward.level}:${reward.track}`);

        return {
          level: reward.level,
          track: reward.track,
          previous: previous
            ? {
                itemId: previous.itemId,
                quantity: previous.quantity
              }
            : null,
          next: {
            itemId: reward.itemId,
            quantity: reward.quantity
          }
        };
      });

      return { season, changes };
    });
  }

  async recordCurrentRewardsReplaceAudit(input: {
    audit: BattlePassAdminAuditData;
    action: string;
    targetId?: string;
    rewardCount: number;
    changes?: BattlePassRewardChange[];
    result: "success" | "failure";
    reason?: string;
  }) {
    await prisma.adminAuditLog.create({
      data: {
        adminId: input.audit.adminId,
        ip: input.audit.ip,
        userAgent: Array.isArray(input.audit.userAgent)
          ? input.audit.userAgent.join(", ")
          : input.audit.userAgent,
        action: input.action,
        targetType: "battle_pass_season",
        targetId: input.targetId,
        metadata: {
          origin: input.audit.origin,
          path: input.audit.path,
          apiKeyId: input.audit.apiKeyId,
          scope: input.audit.scope,
          rewardCount: input.rewardCount,
          rewardType: BATTLE_PASS_REWARD_TYPE_ITEM,
          result: input.result,
          changes: input.changes ?? [],
          reason: input.reason
        }
      }
    });
  }

  async getStatus(userId: string) {
    return prisma.$transaction(async (tx) => {
      const season = await ensureCurrentBattlePassSeasonTx(tx);
      await this.assertCatalogCompleteTx(tx, season.id);
      const progress = await tx.battlePassProgress.findUnique({
        where: {
          userId_seasonId: {
            userId,
            seasonId: season.id
          }
        }
      });

      return this.buildStatusTx(tx, userId, season, progress);
    });
  }

  async start(userId: string) {
    return prisma.$transaction(async (tx) => {
      const now = new Date();
      const season = await ensureCurrentBattlePassSeasonTx(tx, now);
      await this.assertCatalogCompleteTx(tx, season.id);

      const user = await tx.user.findUnique({
        where: { id: userId },
        select: { status: true, discordUserId: true }
      });

      if (!user || user.status === "suspended" || user.status === "deleted") {
        throw new AppError(403, "FORBIDDEN", "Conta indisponivel para iniciar o Passe.");
      }

      if (!hasBattlePassDiscordRequirement(user.discordUserId)) {
        throw new AppError(409, "DISCORD_NOT_LINKED", "Discord nao conectado.");
      }

      const progress = await tx.battlePassProgress.upsert({
        where: {
          userId_seasonId: {
            userId,
            seasonId: season.id
          }
        },
        update: {},
        create: {
          userId,
          seasonId: season.id,
          currentXp: 0,
          currentLevel: 1,
          dailyXp: 0,
          startedAt: now
        }
      });

      return this.buildStatusTx(tx, userId, season, progress);
    });
  }

  async registerSiteVisit(userId: string) {
    const todayKey = getSaoPauloDateKey();

    return this.grantBattlePassXp({
      userId,
      source: "SITE_VISIT",
      sourceReference: `site-visit:${todayKey}`,
      xpAmount: BATTLE_PASS_SITE_VISIT_XP,
      silentIfBlocked: true
    });
  }

  async grantQuestXpForCompletion(userId: string, sourceReference: string) {
    return this.grantBattlePassXp({
      userId,
      source: "QUEST",
      sourceReference,
      xpAmount: BATTLE_PASS_XP_PER_QUEST
    });
  }

  async grantBattlePassXp(input: GrantBattlePassXpInput) {
    if (!Number.isInteger(input.xpAmount) || input.xpAmount <= 0) {
      throw new AppError(400, "BAD_REQUEST", "XP do Passe invalido.");
    }

    try {
      return await prisma.$transaction(async (tx) => {
        const now = new Date();
        const todayKey = getSaoPauloDateKey(now);
        const season = await ensureCurrentBattlePassSeasonTx(tx, now);
        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: { discordUserId: true }
        });

        if (!hasBattlePassDiscordRequirement(user?.discordUserId)) {
          throw new AppError(409, "DISCORD_NOT_LINKED", "Discord nao conectado.");
        }

        let progress = await tx.battlePassProgress.findUnique({
          where: {
            userId_seasonId: {
              userId: input.userId,
              seasonId: season.id
            }
          }
        });

        if (!progress) {
          throw new AppError(409, "BATTLE_PASS_NOT_STARTED", "Passe ainda nao iniciado.");
        }

        await tx.$queryRaw`SELECT "id" FROM "battle_pass_progress" WHERE "id" = ${progress.id}::uuid FOR UPDATE`;
        progress = await tx.battlePassProgress.findUniqueOrThrow({ where: { id: progress.id } });

        const existingEvent = await tx.battlePassXpEvent.findUnique({
          where: {
            seasonId_userId_source_sourceReference: {
              seasonId: season.id,
              userId: input.userId,
              source: input.source,
              sourceReference: input.sourceReference
            }
          }
        });

        if (existingEvent) {
          return {
            grantedXp: 0,
            duplicate: true,
            status: await this.buildStatusTx(tx, input.userId, season, progress)
          };
        }

        const dailyXp = fromDatabaseDate(progress.dailyXpDate) === todayKey ? progress.dailyXp : 0;
        const availableDailyXp = Math.max(0, BATTLE_PASS_DAILY_XP_LIMIT - dailyXp);
        const maxTotalXp = BATTLE_PASS_TOTAL_LEVELS * BATTLE_PASS_XP_PER_LEVEL;
        const availableTotalXp = Math.max(0, maxTotalXp - progress.currentXp);
        const grantedXp = Math.min(input.xpAmount, availableDailyXp, availableTotalXp);

        if (grantedXp <= 0) {
          return {
            grantedXp: 0,
            duplicate: false,
            status: await this.buildStatusTx(tx, input.userId, season, progress)
          };
        }

        await tx.battlePassXpEvent.create({
          data: {
            userId: input.userId,
            seasonId: season.id,
            source: input.source,
            sourceReference: input.sourceReference,
            xpAmount: grantedXp,
            earnedDate: toDatabaseDate(todayKey)
          }
        });

        const currentXp = progress.currentXp + grantedXp;
        const updatedProgress = await tx.battlePassProgress.update({
          where: { id: progress.id },
          data: {
            currentXp,
            currentLevel: calculateBattlePassLevel(currentXp),
            dailyXp: dailyXp + grantedXp,
            dailyXpDate: toDatabaseDate(todayKey)
          }
        });

        return {
          grantedXp,
          duplicate: false,
          status: await this.buildStatusTx(tx, input.userId, season, updatedProgress)
        };
      });
    } catch (error) {
      if (input.silentIfBlocked && error instanceof AppError) {
        return { grantedXp: 0, duplicate: false, ignored: true };
      }

      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return { grantedXp: 0, duplicate: true, status: await this.getStatus(input.userId) };
      }

      throw error;
    }
  }

  async claimReward(input: ClaimBattlePassRewardInput) {
    if (!isBattlePassLevel(input.level)) {
      throw new AppError(400, "BAD_REQUEST", "Nivel do Passe invalido.");
    }

    assertBattlePassTrack(input.track);

    try {
      const result = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const season = await ensureCurrentBattlePassSeasonTx(tx, now);
        let progress = await tx.battlePassProgress.findUnique({
          where: {
            userId_seasonId: {
              userId: input.userId,
              seasonId: season.id
            }
          }
        });

        if (!progress) {
          throw new AppError(409, "BATTLE_PASS_NOT_STARTED", "Passe ainda nao iniciado.");
        }

        await tx.$queryRaw`SELECT "id" FROM "battle_pass_progress" WHERE "id" = ${progress.id}::uuid FOR UPDATE`;
        progress = await tx.battlePassProgress.findUniqueOrThrow({ where: { id: progress.id } });

        const user = await tx.user.findUnique({
          where: { id: input.userId },
          select: { status: true, discordUserId: true }
        });

        if (!user || user.status === "suspended" || user.status === "deleted") {
          throw new AppError(403, "FORBIDDEN", "Conta indisponivel para resgate.");
        }

        if (!hasBattlePassDiscordRequirement(user.discordUserId)) {
          throw new AppError(409, "DISCORD_NOT_LINKED", "Discord nao conectado.");
        }

        if (progress.currentLevel < input.level) {
          throw new AppError(409, "BATTLE_PASS_REWARD_LOCKED", "Recompensa bloqueada.");
        }

        const existingClaim = await tx.battlePassClaim.findUnique({
          where: {
            userId_seasonId_level_track: {
              userId: input.userId,
              seasonId: season.id,
              level: input.level,
              track: input.track
            }
          }
        });

        if (existingClaim) {
          throw new AppError(409, "BATTLE_PASS_ALREADY_CLAIMED", "Recompensa ja resgatada.");
        }

        if (input.track === "PREMIUM") {
          const entitlement = await tx.battlePassEntitlement.findUnique({
            where: {
              userId_seasonId: {
                userId: input.userId,
                seasonId: season.id
              }
            }
          });

          if (entitlement?.status !== "ACTIVE") {
            throw new AppError(409, "BATTLE_PASS_PREMIUM_REQUIRED", "Premium necessario.");
          }
        }

        const linkedAccount = await gameDeliveryService.findLinkedGfAccountNameTx(tx, input.userId);

        if (!linkedAccount) {
          throw new AppError(409, "GAME_ACCOUNT_NOT_LINKED", "Conta do jogo vinculada nao encontrada.");
        }

        const reward = await tx.battlePassReward.findUnique({
          where: {
            seasonId_level_track: {
              seasonId: season.id,
              level: input.level,
              track: input.track
            }
          }
        });

        if (!reward || reward.rewardType !== BATTLE_PASS_REWARD_TYPE_ITEM || reward.itemId <= 0 || reward.quantity <= 0) {
          throw new AppError(409, "CONFLICT", "Recompensa indisponivel no momento.");
        }

        const claim = await tx.battlePassClaim.create({
          data: {
            userId: input.userId,
            seasonId: season.id,
            rewardId: reward.id,
            level: input.level,
            track: input.track,
            claimedAt: now
          }
        });
        const rewardDelivery = await tx.rewardDelivery.create({
          data: {
            userId: input.userId,
            status: "pending",
            rewardType: "BATTLE_PASS_ITEM",
            rewardAmount: reward.quantity,
            idempotencyKey: `battle_pass_delivery:${claim.id}`
          }
        });
        const gameDelivery = await gameDeliveryService.createBattlePassItemDeliveryTx(tx, {
          userId: input.userId,
          seasonId: season.id,
          battlePassClaimId: claim.id,
          rewardDeliveryId: rewardDelivery.id,
          level: input.level,
          track: input.track,
          itemId: reward.itemId,
          itemQuantity: reward.quantity,
          requestInfo: input.requestInfo
        });
        const claimWithDelivery = await tx.battlePassClaim.update({
          where: { id: claim.id },
          data: {
            rewardDeliveryId: rewardDelivery.id,
            gameDeliveryId: gameDelivery.id
          }
        });

        if (gameDelivery.status === "failed") {
          await tx.rewardDelivery.update({
            where: { id: rewardDelivery.id },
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
          eventType: "BATTLE_PASS_CLAIM_CREATED",
          entityType: "battle_pass_claim",
          entityId: claimWithDelivery.id,
          userId: input.userId,
          rewardDeliveryId: rewardDelivery.id,
          idempotencyKey: input.idempotencyKey,
          requestInfo: input.requestInfo,
          success: true,
          metadata: {
            seasonId: season.id,
            level: input.level,
            track: input.track,
            itemId: reward.itemId,
            quantity: reward.quantity,
            gameDeliveryId: gameDelivery.id
          }
        });

        return { claim: claimWithDelivery, gameDelivery };
      });

      if (result.gameDelivery.status === "pending") {
        await gameDeliveryService.processDeliveryById(result.gameDelivery.id, input.requestInfo);
      }

      return {
        claim: {
          id: result.claim.id,
          level: result.claim.level,
          track: result.claim.track,
          claimedAt: result.claim.claimedAt.toISOString()
        },
        status: await this.getStatus(input.userId)
      };
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        throw new AppError(409, "BATTLE_PASS_ALREADY_CLAIMED", "Recompensa ja resgatada.");
      }

      throw error;
    }
  }

  async createPremiumOrder(userId: string) {
    return prisma.$transaction(async (tx) => {
      const season = await ensureCurrentBattlePassSeasonTx(tx);
      const [user, progress] = await Promise.all([
        tx.user.findUnique({
          where: { id: userId },
          select: { discordUserId: true }
        }),
        tx.battlePassProgress.findUnique({
          where: {
            userId_seasonId: {
              userId,
              seasonId: season.id
            }
          }
        })
      ]);

      if (!hasBattlePassDiscordRequirement(user?.discordUserId)) {
        throw new AppError(409, "DISCORD_NOT_LINKED", "Discord nao conectado.");
      }

      if (!progress) {
        throw new AppError(409, "BATTLE_PASS_NOT_STARTED", "Passe ainda nao iniciado.");
      }

      const entitlement = await tx.battlePassEntitlement.findUnique({
        where: {
          userId_seasonId: {
            userId,
            seasonId: season.id
          }
        }
      });

      if (entitlement?.status === "ACTIVE") {
        return { premiumActive: true, status: await this.buildStatusTx(tx, userId, season, progress) };
      }

      throw new AppError(
        503,
        "BATTLE_PASS_PREMIUM_ORDER_UNAVAILABLE",
        "Compra Premium do Passe ainda nao esta configurada."
      );
    });
  }

  private async assertCatalogCompleteTx(tx: BattlePassTx, seasonId: string) {
    const rewards = await tx.battlePassReward.findMany({
      where: { seasonId },
      select: { level: true, track: true, rewardType: true, itemId: true, quantity: true }
    });
    const completeKeys = new Set(
      rewards
        .filter((reward) =>
          isBattlePassLevel(reward.level) &&
          BATTLE_PASS_TRACKS.includes(reward.track as BattlePassTrack) &&
          reward.rewardType === BATTLE_PASS_REWARD_TYPE_ITEM &&
          reward.itemId > 0 &&
          reward.quantity > 0
        )
        .map((reward) => `${reward.level}:${reward.track}`)
    );

    if (completeKeys.size !== BATTLE_PASS_TOTAL_LEVELS * BATTLE_PASS_TRACKS.length) {
      throw new AppError(
        409,
        "BATTLE_PASS_CATALOG_INCOMPLETE",
        "Catalogo do Passe de Batalha incompleto."
      );
    }
  }

  private findSeasonWithRewardsTx(tx: BattlePassTx, seasonId: string): Promise<BattlePassSeasonWithRewards> {
    return tx.battlePassSeason.findUniqueOrThrow({
      where: { id: seasonId },
      include: {
        rewards: {
          orderBy: [{ level: "asc" }, { track: "asc" }]
        }
      }
    });
  }

  private async buildStatusTx(
    tx: BattlePassTx,
    userId: string,
    season: { id: string; year: number; month: number; startsAt: Date; endsAt: Date },
    progress: {
      id: string;
      currentXp: number;
      currentLevel: number;
      dailyXp: number;
      dailyXpDate: Date | null;
      startedAt: Date;
    } | null
  ) {
    const [rewards, claims, user, entitlement, linkedAccount] = await Promise.all([
      tx.battlePassReward.findMany({
        where: { seasonId: season.id },
        orderBy: [{ level: "asc" }, { track: "asc" }]
      }),
      tx.battlePassClaim.findMany({
        where: { userId, seasonId: season.id },
        select: { level: true, track: true, claimedAt: true }
      }),
      tx.user.findUnique({
        where: { id: userId },
        select: { discordUserId: true }
      }),
      tx.battlePassEntitlement.findUnique({
        where: {
          userId_seasonId: {
            userId,
            seasonId: season.id
          }
        }
      }),
      gameDeliveryService.findLinkedGfAccountNameTx(tx, userId)
    ]);
    const rewardItemIds = [...new Set(rewards.map((reward) => reward.itemId))];
    const catalogItems = rewardItemIds.length > 0
      ? await tx.item.findMany({
          where: { id: { in: rewardItemIds } },
          select: { id: true, name: true, iconName: true }
        })
      : [];
    const itemsById = new Map(catalogItems.map((item) => [item.id, item]));
    const claimMap = new Map(claims.map((claim) => [`${claim.level}:${claim.track}`, claim]));
    const discordLinked = hasBattlePassDiscordRequirement(user?.discordUserId);
    const started = Boolean(progress);
    const premiumActive = entitlement?.status === "ACTIVE";
    const gameAccountLinked = Boolean(linkedAccount);
    const progressSummary = calculateBattlePassProgress(progress?.currentXp ?? 0);
    const dailyDateKey = fromDatabaseDate(progress?.dailyXpDate);
    const dailyXp = dailyDateKey === getSaoPauloDateKey() ? progress?.dailyXp ?? 0 : 0;

    return {
      season: {
        id: season.id,
        year: season.year,
        month: season.month,
        startsAt: season.startsAt.toISOString(),
        endsAt: season.endsAt.toISOString()
      },
      started,
      requirements: {
        discordLinked,
        gameAccountLinked,
        battlePassStarted: started
      },
      progress: {
        ...progressSummary,
        dailyXp,
        dailyXpLimit: BATTLE_PASS_DAILY_XP_LIMIT,
        startedAt: progress?.startedAt.toISOString() ?? null
      },
      premiumActive,
      rewardsFree: this.serializeRewards(rewards, "FREE", itemsById, claimMap, {
        discordLinked,
        started,
        currentLevel: progressSummary.currentLevel,
        premiumActive,
        gameAccountLinked
      }),
      rewardsPremium: this.serializeRewards(rewards, "PREMIUM", itemsById, claimMap, {
        discordLinked,
        started,
        currentLevel: progressSummary.currentLevel,
        premiumActive,
        gameAccountLinked
      })
    };
  }

  private serializeRewards(
    rewards: Array<{
      level: number;
      track: string;
      itemId: number;
      quantity: number;
    }>,
    track: BattlePassTrack,
    itemsById: Map<number, { name: string; iconName: string }>,
    claimMap: Map<string, { claimedAt: Date }>,
    stateInput: {
      discordLinked: boolean;
      started: boolean;
      currentLevel: number;
      premiumActive: boolean;
      gameAccountLinked: boolean;
    }
  ) {
    return rewards
      .filter((reward) => reward.track === track)
      .map((reward) => {
        const item = itemsById.get(reward.itemId);
        const claim = claimMap.get(`${reward.level}:${track}`);

        return {
          level: reward.level,
          track,
          itemId: reward.itemId,
          quantity: reward.quantity,
          name: item?.name ?? `Item #${reward.itemId}`,
          iconUrl: itemIconUrl(item?.iconName),
          state: getBattlePassRewardState({
            claimed: Boolean(claim),
            level: reward.level,
            track,
            currentLevel: stateInput.currentLevel,
            premiumActive: stateInput.premiumActive
          }),
          claimBlockedReason: getBattlePassClaimBlockedReason({
            claimed: Boolean(claim),
            discordLinked: stateInput.discordLinked,
            gameAccountLinked: stateInput.gameAccountLinked,
            started: stateInput.started,
            level: reward.level,
            track,
            currentLevel: stateInput.currentLevel,
            premiumActive: stateInput.premiumActive
          }),
          claimedAt: claim?.claimedAt.toISOString() ?? null
        };
      });
  }
}

export const battlePassService = new BattlePassService();
export const battlePassQuestProvider = new BattlePassQuestProvider();
