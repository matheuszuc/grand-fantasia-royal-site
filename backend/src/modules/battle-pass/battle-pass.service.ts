import { randomBytes } from "node:crypto";

import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import {
  addHours,
  addMinutes,
  getHeaderValue,
  hashRequest,
  idempotencyKeySchema
} from "../idempotency/idempotency.utils.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { getPaymentProvider } from "../payments/payment-provider.factory.js";
import type { PixCharge } from "../payments/payment-provider.types.js";
import { buildCreateOrderResponse } from "../orders/orders.service.js";
import type {
  BattlePassPlayersQuery,
  ReplaceBattlePassRewardsBody,
  UpdateBattlePassRewardBody,
  UpsertBattlePassRewardSlotBody
} from "./battle-pass.schemas.js";
import { lockBattlePassPremiumPurchaseTx } from "./battle-pass-premium-lock.js";
import { verifyPremiumChargeWithProvider } from "./battle-pass-premium-payment.service.js";
import {
  BATTLE_PASS_PREMIUM_OPEN_ORDER_STATUSES,
  BATTLE_PASS_PREMIUM_PRICE_CENTS,
  BATTLE_PASS_PREMIUM_REWARD_AMOUNT,
  BATTLE_PASS_PREMIUM_REWARD_TYPE,
  BATTLE_PASS_REWARD_TYPE_ITEM,
  BATTLE_PASS_SITE_VISIT_XP,
  BATTLE_PASS_TOTAL_LEVELS,
  BATTLE_PASS_TRACKS,
  BATTLE_PASS_XP_PER_LEVEL,
  calculateBattlePassLevel,
  calculateBattlePassProgress,
  getBattlePassClaimBlockedReason,
  getBattlePassRewardState,
  getSaoPauloDateKey,
  getSaoPauloMonthRange,
  getSaoPauloYearMonth,
  hasBattlePassDiscordRequirement,
  isBattlePassLevel,
  toDatabaseDate,
  type BattlePassTrack
} from "./battle-pass.logic.js";

const battlePassPremiumOrderCreateScope = "battle_pass_premium_order_create";

function hasProviderCharge(payment: { providerPaymentId: string | null; providerTxid: string | null } | null) {
  return Boolean(payment && (payment.providerPaymentId || payment.providerTxid));
}

function premiumPaymentHeldError() {
  return new AppError(
    409,
    "BATTLE_PASS_PREMIUM_PAYMENT_HELD",
    "Seu pagamento do Passe Premium esta em analise. Aguarde a liberacao antes de comprar novamente."
  );
}

function premiumPaymentCheckUnavailableError() {
  return new AppError(
    503,
    "BATTLE_PASS_PREMIUM_PAYMENT_CHECK_UNAVAILABLE",
    "Nao foi possivel confirmar o status do seu Pix pendente. Tente novamente em instantes."
  );
}

// Resposta de compra montada a partir da cobranca ja gravada (sem nova chamada de
// criacao na Woovi). Mesmo formato de POST /battle-pass/premium/order.
function buildStoredPremiumChargeResponse(
  order: Parameters<typeof buildCreateOrderResponse>[0],
  payment: Parameters<typeof buildCreateOrderResponse>[1] & {
    pixCopyPaste: string | null;
    qrCodeData: string | null;
    expiresAt: Date | null;
  },
  charge?: PixCharge
) {
  return buildCreateOrderResponse(order, payment, {
    status: "pending",
    pixCopiaECola: payment.pixCopyPaste ?? charge?.pixCopiaECola ?? null,
    qrCodeImage: payment.qrCodeData ?? charge?.qrCodeImage ?? null,
    expiresAt: charge?.expiresAt ?? payment.expiresAt ?? order.expiresAt,
    unavailableReason: null
  });
}

function isCreateOrderResponseShape(value: unknown): value is ReturnType<typeof buildCreateOrderResponse> {
  return Boolean(value && typeof value === "object" && "order" in value && "payment" in value);
}

type BattlePassSeasonClient = Pick<
  Prisma.TransactionClient,
  "battlePassSeason" | "battlePassReward"
>;
type BattlePassTx = Prisma.TransactionClient;

type GrantBattlePassXpInput = {
  userId: string;
  source: "SITE_VISIT" | "QUEST" | "ADMIN_ADJUSTMENT" | "ARENA_WIN";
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
  isPubliclyVisible: boolean;
  rewards: Array<{
    id: string;
    level: number;
    track: string;
    rewardType: string;
    itemId: number;
    itemName: string | null;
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

type BattlePassCatalogHealth = {
  complete: boolean;
  expectedFree: number;
  expectedPremium: number;
  freeCount: number;
  premiumCount: number;
  missingFreeLevels: number[];
  missingPremiumLevels: number[];
  duplicateSlots: Array<{ level: number; track: string; count: number }>;
  invalidRewards: Array<{
    rewardId: string;
    level: number;
    track: string;
    reasons: string[];
  }>;
  outOfRangeRewards: Array<{ rewardId: string; level: number; track: string }>;
};

type BattlePassCatalogReward = {
  id: string;
  level: number;
  track: string;
  rewardType: string;
  itemId: number;
  quantity: number;
};

type BattlePassCatalogSlot = {
  rewardId: string;
  itemId: number;
  itemName: string | null;
  quantity: number;
  rewardType: string;
  track: BattlePassTrack;
};

type BattlePassCatalogLevel = {
  level: number;
  free: BattlePassCatalogSlot | null;
  premium: BattlePassCatalogSlot | null;
};

type BattlePassRewardSlotResult = {
  season: {
    id: string;
    year: number;
    month: number;
    status: string;
    startsAt: Date;
    endsAt: Date;
  };
  previous: {
    itemId: number;
    quantity: number;
  } | null;
  reward: {
    rewardId: string;
    seasonId: string;
    level: number;
    track: string;
    rewardType: string;
    itemId: number;
    itemName: string | null;
    quantity: number;
  };
  created: boolean;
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
  async getCurrentSeasonPlayers(query: BattlePassPlayersQuery) {
    return prisma.$transaction(async (tx) => {
      const season = await this.resolveCurrentActiveSeasonTx(tx);
      const seasonId = season.id;
      const participation: Prisma.UserWhereInput = {
        OR: [
          { battlePassProgress: { some: { seasonId } } },
          { battlePassEntitlements: { some: { seasonId } } },
          { battlePassXpEvents: { some: { seasonId } } },
          { battlePassClaims: { some: { seasonId } } }
        ]
      };
      const premium: Prisma.UserWhereInput = {
        battlePassEntitlements: { some: { seasonId, status: "ACTIVE" } }
      };
      const conditions: Prisma.UserWhereInput[] = [participation];
      if (query.passType === "PREMIUM") conditions.push(premium);
      if (query.passType === "BASIC") conditions.push({ NOT: premium });
      if (query.search) conditions.push({ OR: [
        { name: { contains: query.search, mode: "insensitive" } },
        { email: { contains: query.search, mode: "insensitive" } }
      ] });
      const where: Prisma.UserWhereInput = { AND: conditions };
      const [participants, premiumCount, level, total, users] = await Promise.all([
        tx.user.count({ where: participation }),
        tx.user.count({ where: { AND: [participation, premium] } }),
        tx.battlePassProgress.aggregate({ where: { seasonId }, _max: { currentLevel: true } }),
        tx.user.count({ where }),
        tx.user.findMany({
          where,
          orderBy: [{ name: "asc" }, { id: "asc" }],
          skip: (query.page - 1) * query.pageSize,
          take: query.pageSize,
          select: {
            id: true, name: true, email: true,
            battlePassProgress: { where: { seasonId }, select: { currentLevel: true, currentXp: true, updatedAt: true } },
            battlePassEntitlements: { where: { seasonId, status: "ACTIVE" }, select: { updatedAt: true } }
          }
        })
      ]);

      return {
        season: { id: season.id, status: season.status, startsAt: season.startsAt, endsAt: season.endsAt },
        summary: { participants, basic: participants - premiumCount, premium: premiumCount, highestLevel: level._max.currentLevel ?? 0 },
        players: users.map((user) => {
          const progress = user.battlePassProgress[0];
          const entitlement = user.battlePassEntitlements[0];
          return {
            userId: user.id, name: user.name, email: user.email,
            passType: entitlement ? "PREMIUM" : "BASIC",
            premiumActive: Boolean(entitlement),
            currentLevel: progress?.currentLevel ?? 1,
            currentXp: progress?.currentXp ?? 0,
            updatedAt: progress?.updatedAt ?? entitlement?.updatedAt ?? null
          };
        }),
        pagination: { page: query.page, pageSize: query.pageSize, total, totalPages: Math.ceil(total / query.pageSize) }
      };
    });
  }

  async getCurrentSeasonWithRewards() {
    return prisma.$transaction(async (tx) => {
      const season = await this.resolveCurrentActiveSeasonTx(tx);
      return this.findSeasonWithRewardsTx(tx, season.id);
    });
  }

  async getCurrentBattlePassCatalog() {
    return prisma.$transaction(async (tx) => {
      const season = await this.resolveCurrentActiveSeasonTx(tx);
      const rewards = await tx.battlePassReward.findMany({
        where: { seasonId: season.id },
        orderBy: [{ level: "asc" }, { track: "asc" }]
      });

      const itemIds = [...new Set(rewards.map((reward) => reward.itemId))];
      const items = itemIds.length > 0
        ? await tx.item.findMany({
            where: { id: { in: itemIds } },
            select: { id: true, name: true }
          })
        : [];
      const itemsById = new Map(items.map((item) => [item.id, item.name]));

      return {
        season: {
          id: season.id,
          name: `Temporada ${String(season.month).padStart(2, "0")}/${season.year}`,
          year: season.year,
          month: season.month,
          status: season.status,
          isPubliclyVisible: season.isPubliclyVisible,
          startsAt: season.startsAt.toISOString(),
          endsAt: season.endsAt.toISOString(),
          maxLevel: BATTLE_PASS_TOTAL_LEVELS
        },
        levels: this.buildCatalogLevels(rewards, itemsById),
        integrity: this.buildCatalogHealth(rewards)
      };
    });
  }

  async updateCurrentSeasonVisibility(input: {
    isPubliclyVisible: boolean;
    audit: BattlePassAdminAuditData;
  }) {
    return prisma.$transaction(async (tx) => {
      const current = await this.resolveCurrentActiveSeasonTx(tx);
      const season = await tx.battlePassSeason.update({
        where: { id: current.id },
        data: { isPubliclyVisible: input.isPubliclyVisible }
      });

      await tx.adminAuditLog.create({
        data: {
          adminId: input.audit.adminId,
          ip: input.audit.ip,
          userAgent: Array.isArray(input.audit.userAgent)
            ? input.audit.userAgent.join(", ")
            : input.audit.userAgent,
          action: "ADMIN_BATTLE_PASS_VISIBILITY_UPDATED",
          targetType: "battle_pass_season",
          targetId: season.id,
          metadata: {
            origin: input.audit.origin,
            path: input.audit.path,
            apiKeyId: input.audit.apiKeyId,
            scope: input.audit.scope,
            isPubliclyVisible: season.isPubliclyVisible
          }
        }
      });

      return season;
    });
  }

  async resetCurrentSeasonProgress(input: { audit: BattlePassAdminAuditData }) {
    return prisma.$transaction(async (tx) => {
      const season = await this.resolveCurrentActiveSeasonTx(tx);

      const claims = await tx.battlePassClaim.deleteMany({ where: { seasonId: season.id } });
      const entitlements = await tx.battlePassEntitlement.deleteMany({ where: { seasonId: season.id } });
      const progress = await tx.battlePassProgress.deleteMany({ where: { seasonId: season.id } });
      const xpEvents = await tx.battlePassXpEvent.deleteMany({ where: { seasonId: season.id } });
      const affected = {
        claims: claims.count,
        entitlements: entitlements.count,
        progress: progress.count,
        xpEvents: xpEvents.count
      };

      await tx.adminAuditLog.create({
        data: {
          adminId: input.audit.adminId,
          ip: input.audit.ip,
          userAgent: Array.isArray(input.audit.userAgent)
            ? input.audit.userAgent.join(", ")
            : input.audit.userAgent,
          action: "ADMIN_BATTLE_PASS_PROGRESS_RESET",
          targetType: "battle_pass_season",
          targetId: season.id,
          metadata: {
            origin: input.audit.origin,
            path: input.audit.path,
            apiKeyId: input.audit.apiKeyId,
            scope: input.audit.scope,
            affected
          }
        }
      });

      return { seasonId: season.id, affected };
    });
  }

  async updateCurrentRewardById(
    rewardId: string,
    input: Pick<UpdateBattlePassRewardBody, "itemId" | "quantity">
  ) {
    return prisma.$transaction(async (tx) => {
      const season = await this.resolveCurrentActiveSeasonTx(tx);
      const reward = await tx.battlePassReward.findUnique({
        where: { id: rewardId }
      });

      if (!reward) {
        throw new AppError(
          404,
          "BATTLE_PASS_REWARD_NOT_FOUND",
          "Recompensa do Passe de Batalha nao encontrada."
        );
      }

      if (reward.seasonId !== season.id) {
        throw new AppError(
          409,
          "BATTLE_PASS_SEASON_CONFLICT",
          "Recompensa nao pertence a temporada ativa do Passe de Batalha."
        );
      }

      const item = await tx.item.findUnique({
        where: { id: input.itemId },
        select: { id: true, name: true }
      });

      if (!item) {
        throw new AppError(400, "BAD_REQUEST", "Item do catalogo nao encontrado.");
      }

      const previous = {
        itemId: reward.itemId,
        quantity: reward.quantity
      };
      const updated = await tx.battlePassReward.update({
        where: { id: reward.id },
        data: {
          itemId: input.itemId,
          quantity: input.quantity
        }
      });

      return {
        season,
        previous,
        reward: {
          rewardId: updated.id,
          seasonId: updated.seasonId,
          level: updated.level,
          track: updated.track,
          rewardType: updated.rewardType,
          itemId: updated.itemId,
          itemName: item.name,
          quantity: updated.quantity
        }
      };
    });
  }

  async upsertCurrentRewardSlot(
    level: number,
    track: BattlePassTrack,
    input: UpsertBattlePassRewardSlotBody
  ): Promise<BattlePassRewardSlotResult> {
    if (!isBattlePassLevel(level)) {
      throw new AppError(400, "BAD_REQUEST", "Nivel do Passe invalido.");
    }
    assertBattlePassTrack(track);

    return prisma.$transaction(async (tx) => {
      const season = await this.resolveCurrentActiveSeasonTx(tx);
      const item = await tx.item.findUnique({
        where: { id: input.itemId },
        select: { id: true, name: true }
      });

      if (!item) {
        throw new AppError(400, "BAD_REQUEST", "Item do catalogo nao encontrado.");
      }

      const existing = await tx.battlePassReward.findUnique({
        where: {
          seasonId_level_track: {
            seasonId: season.id,
            level,
            track
          }
        }
      });
      const previous = existing
        ? {
            itemId: existing.itemId,
            quantity: existing.quantity
          }
        : null;
      const reward = await tx.battlePassReward.upsert({
        where: {
          seasonId_level_track: {
            seasonId: season.id,
            level,
            track
          }
        },
        update: {
          rewardType: input.rewardType,
          itemId: input.itemId,
          quantity: input.quantity
        },
        create: {
          seasonId: season.id,
          level,
          track,
          rewardType: input.rewardType,
          itemId: input.itemId,
          quantity: input.quantity
        }
      });

      return {
        season,
        previous,
        created: !existing,
        reward: {
          rewardId: reward.id,
          seasonId: reward.seasonId,
          level: reward.level,
          track: reward.track,
          rewardType: reward.rewardType,
          itemId: reward.itemId,
          itemName: item.name,
          quantity: reward.quantity
        }
      };
    });
  }

  async deleteCurrentRewardSlot(level: number, track: BattlePassTrack) {
    if (!isBattlePassLevel(level)) {
      throw new AppError(400, "BAD_REQUEST", "Nivel do Passe invalido.");
    }
    assertBattlePassTrack(track);

    return prisma.$transaction(async (tx) => {
      const season = await this.resolveCurrentActiveSeasonTx(tx);
      const reward = await tx.battlePassReward.findUnique({
        where: {
          seasonId_level_track: {
            seasonId: season.id,
            level,
            track
          }
        }
      });

      if (!reward) {
        throw new AppError(
          404,
          "BATTLE_PASS_REWARD_NOT_FOUND",
          "Recompensa do Passe de Batalha nao encontrada."
        );
      }

      const claims = await tx.battlePassClaim.count({
        where: {
          seasonId: season.id,
          level,
          track
        }
      });

      if (claims > 0) {
        throw new AppError(
          409,
          "BATTLE_PASS_REWARD_HAS_CLAIMS",
          "Recompensa do Passe de Batalha ja possui resgates vinculados."
        );
      }

      await tx.battlePassReward.delete({
        where: { id: reward.id }
      });

      return {
        season,
        reward: {
          rewardId: reward.id,
          seasonId: reward.seasonId,
          level: reward.level,
          track: reward.track,
          rewardType: reward.rewardType,
          itemId: reward.itemId,
          quantity: reward.quantity
        }
      };
    });
  }

  async replaceCurrentSeasonRewards(rewards: ReplaceBattlePassRewardsBody["rewards"]) {
    return prisma.$transaction(async (tx) => {
      const currentSeason = await this.resolveCurrentActiveSeasonTx(tx);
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

  async recordRewardUpdateAudit(input: {
    audit: BattlePassAdminAuditData;
    action: string;
    targetId?: string;
    seasonId?: string;
    level?: number;
    track?: string;
    previous?: {
      itemId: number;
      quantity: number;
    };
    next?: {
      itemId: number;
      quantity: number;
    };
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
        targetType: "battle_pass_reward",
        targetId: input.targetId,
        metadata: {
          origin: input.audit.origin,
          path: input.audit.path,
          apiKeyId: input.audit.apiKeyId,
          scope: input.audit.scope,
          seasonId: input.seasonId,
          level: input.level,
          track: input.track,
          previous: input.previous,
          next: input.next,
          result: input.result,
          reason: input.reason
        }
      }
    });
  }

  async getStatus(userId: string) {
    return prisma.$transaction(async (tx) => {
      const season = await ensureCurrentBattlePassSeasonTx(tx);
      if (season.isPubliclyVisible === false) {
        return {
          available: false as const,
          season: {
            id: season.id,
            year: season.year,
            month: season.month,
            startsAt: season.startsAt.toISOString(),
            endsAt: season.endsAt.toISOString()
          },
          started: false,
          requirements: {
            discordLinked: false,
            gameAccountLinked: false,
            battlePassStarted: false
          },
          progress: {
            ...calculateBattlePassProgress(0),
            startedAt: null
          },
          premiumActive: false,
          premiumPurchaseEnabled: false,
          premiumPrice: { amountCents: BATTLE_PASS_PREMIUM_PRICE_CENTS, currency: "BRL" },
          catalog: {
            complete: false,
            expectedFree: BATTLE_PASS_TOTAL_LEVELS,
            expectedPremium: BATTLE_PASS_TOTAL_LEVELS,
            freeCount: 0,
            premiumCount: 0,
            missingFreeLevels: [],
            missingPremiumLevels: [],
            duplicateSlots: [],
            invalidRewards: [],
            outOfRangeRewards: []
          },
          rewardsFree: [],
          rewardsPremium: []
        };
      }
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
      this.assertPubliclyAvailable(season);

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
          startedAt: now
        }
      });

      return this.buildStatusTx(tx, userId, season, progress);
    });
  }

  async registerSiteVisit(userId: string) {
    const season = await ensureCurrentBattlePassSeasonTx(prisma);
    this.assertPubliclyAvailable(season);
    const todayKey = getSaoPauloDateKey();

    return this.grantBattlePassXp({
      userId,
      source: "SITE_VISIT",
      sourceReference: `site-visit:${todayKey}`,
      xpAmount: BATTLE_PASS_SITE_VISIT_XP,
      silentIfBlocked: true
    });
  }

  async grantQuestXpForCompletion(userId: string, sourceReference: string, xpAmount: number) {
    return this.grantBattlePassXp({
      userId,
      source: "QUEST",
      sourceReference,
      xpAmount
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

        const maxTotalXp = BATTLE_PASS_TOTAL_LEVELS * BATTLE_PASS_XP_PER_LEVEL;
        const availableTotalXp = Math.max(0, maxTotalXp - progress.currentXp);
        const grantedXp = Math.min(input.xpAmount, availableTotalXp);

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
            currentLevel: calculateBattlePassLevel(currentXp)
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
        this.assertPubliclyAvailable(season);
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

        if (!reward) {
          throw new AppError(
            409,
            "BATTLE_PASS_REWARD_NOT_CONFIGURED",
            "Recompensa do Passe de Batalha nao configurada."
          );
        }

        if (reward.rewardType !== BATTLE_PASS_REWARD_TYPE_ITEM || reward.itemId <= 0 || reward.quantity <= 0) {
          throw new AppError(
            409,
            "BATTLE_PASS_CATALOG_INCOMPLETE",
            "Catalogo do Passe de Batalha incompleto."
          );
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

  async createPremiumOrder(input: {
    userId: string;
    idempotencyKey: string;
    requestInfo: AuditRequestInfo & { method?: string; path?: string };
  }) {
    if (!env.BATTLE_PASS_PREMIUM_ENABLED) {
      throw new AppError(
        404,
        "BATTLE_PASS_PREMIUM_DISABLED",
        "Passe Premium indisponivel durante o beta."
      );
    }

    const { userId, idempotencyKey, requestInfo } = input;
    const season = await ensureCurrentBattlePassSeasonTx(prisma);
    this.assertPubliclyAvailable(season);

    const user = await prisma.user.findUnique({
      where: { id: userId },
      select: { id: true, email: true, name: true, status: true, discordUserId: true }
    });

    if (!user || user.status === "suspended" || user.status === "deleted") {
      throw new AppError(403, "FORBIDDEN", "Conta indisponivel para compra do Passe Premium.");
    }

    if (!hasBattlePassDiscordRequirement(user.discordUserId)) {
      throw new AppError(409, "DISCORD_NOT_LINKED", "Discord nao conectado.");
    }

    const progress = await prisma.battlePassProgress.findUnique({
      where: {
        userId_seasonId: {
          userId,
          seasonId: season.id
        }
      }
    });

    if (!progress) {
      throw new AppError(409, "BATTLE_PASS_NOT_STARTED", "Passe ainda nao iniciado.");
    }

    const linkedAccount = await gameDeliveryService.findLinkedGfAccountNameTx(prisma, userId);

    if (!linkedAccount) {
      throw new AppError(409, "GAME_ACCOUNT_NOT_LINKED", "Conta do jogo vinculada nao encontrada.");
    }

    const entitlement = await prisma.battlePassEntitlement.findUnique({
      where: {
        userId_seasonId: {
          userId,
          seasonId: season.id
        }
      }
    });

    if (entitlement?.status === "ACTIVE") {
      throw new AppError(
        409,
        "BATTLE_PASS_PREMIUM_ALREADY_ACTIVE",
        "Voce ja possui o Passe Premium desta temporada."
      );
    }

    const requestHash = hashRequest({
      scope: battlePassPremiumOrderCreateScope,
      userId,
      method: requestInfo.method ?? "POST",
      path: requestInfo.path ?? "/battle-pass/premium/order",
      body: { seasonId: season.id }
    });

    const existingIdempotency = await prisma.idempotencyKey.findUnique({
      where: {
        scope_key: {
          scope: battlePassPremiumOrderCreateScope,
          key: idempotencyKey
        }
      }
    });

    if (existingIdempotency) {
      if (
        existingIdempotency.userId !== userId ||
        existingIdempotency.requestHash !== requestHash
      ) {
        throw new AppError(409, "CONFLICT", "Idempotency-Key reutilizada com dados diferentes.");
      }

      if (
        existingIdempotency.status === "succeeded" &&
        existingIdempotency.responseStatus &&
        isCreateOrderResponseShape(existingIdempotency.responseBody)
      ) {
        return {
          statusCode: existingIdempotency.responseStatus,
          body: existingIdempotency.responseBody
        };
      }

      throw new AppError(409, "CONFLICT", "Pedido ainda esta em processamento.");
    }

    // A decisao de reaproveitar ou criar e do backend, nao da Idempotency-Key do
    // navegador (que muda a cada clique). Uma compra anterior nao resolvida e
    // verificada na Woovi antes de qualquer nova cobranca.
    for (let attempt = 0; attempt < 2; attempt += 1) {
      const resolution = await this.resolveOpenPremiumOrder(userId, season.id, requestInfo.requestId);
      if (resolution.kind === "pending") {
        return { statusCode: 200, body: resolution.body };
      }
      if (resolution.kind === "active") {
        throw new AppError(
          409,
          "BATTLE_PASS_PREMIUM_ALREADY_ACTIVE",
          "Voce ja possui o Passe Premium desta temporada."
        );
      }
      if (resolution.kind === "held") {
        throw premiumPaymentHeldError();
      }
      if (resolution.kind === "unresolved") {
        throw premiumPaymentCheckUnavailableError();
      }
      if (resolution.kind === "none") break;
      // "closed": a Woovi confirmou que a cobranca anterior expirou/foi cancelada;
      // reavalia uma vez e, sem pendencias, cria uma nova.
    }

    // Phase A: short DB-only transaction creating (or reusing) the pending
    // Order + Payment + idempotency record. Mirrors OrdersService.createOrder's
    // two-phase pattern so the Pix provider call never runs inside a DB transaction.
    const context = await this.createPendingPremiumOrderContext({
      userId,
      seasonId: season.id,
      idempotencyKey,
      requestHash,
      requestInfo
    });

    // Uma requisicao concorrente criou a cobranca entre a verificacao e o lock:
    // devolve a mesma cobranca em vez de gerar outra.
    if (context.kind === "existing") {
      return { statusCode: 200, body: context.body };
    }

    // Phase B: call the provider OUTSIDE the transaction, then finalize.
    return this.attachPixChargeToPremiumOrder({
      context,
      user,
      idempotencyKey,
      requestInfo
    });
  }

  private findOpenPremiumOrders(
    client: Prisma.TransactionClient,
    userId: string,
    seasonId: string
  ) {
    return client.order.findMany({
      where: {
        userId,
        rewardType: BATTLE_PASS_PREMIUM_REWARD_TYPE,
        status: { in: [...BATTLE_PASS_PREMIUM_OPEN_ORDER_STATUSES] },
        metadata: {
          path: ["battlePassSeasonId"],
          equals: seasonId
        }
      },
      orderBy: { createdAt: "desc" },
      include: { payment: true }
    });
  }

  /**
   * Estado da compra Premium ainda nao resolvida da conta na temporada. Cobrancas
   * ja criadas sao conferidas na Woovi: o prazo local de 30 min nunca basta para
   * considera-las expiradas.
   */
  private async resolveOpenPremiumOrder(
    userId: string,
    seasonId: string,
    requestId?: string
  ): Promise<
    | { kind: "none" }
    | { kind: "pending"; body: ReturnType<typeof buildStoredPremiumChargeResponse> }
    | { kind: "active" }
    | { kind: "held" }
    | { kind: "closed" }
    | { kind: "unresolved" }
  > {
    const openOrders = await this.findOpenPremiumOrders(prisma, userId, seasonId);

    if (openOrders.some((order) => order.status === "approved_held")) {
      return { kind: "held" };
    }

    const chargedOrders = openOrders.filter((order) => hasProviderCharge(order.payment));
    if (chargedOrders.length === 0) {
      return { kind: "none" };
    }

    let closedAny = false;
    for (const order of chargedOrders) {
      const verification = await verifyPremiumChargeWithProvider(
        order,
        "battle_pass_premium_open_order_check",
        requestId
      );

      if (verification.kind === "pending") {
        return {
          kind: "pending",
          body: buildStoredPremiumChargeResponse(order, order.payment!, verification.charge)
        };
      }
      if (verification.kind === "approved") {
        return verification.held ? { kind: "held" } : { kind: "active" };
      }
      if (verification.kind === "unresolved") {
        return { kind: "unresolved" };
      }
      closedAny = true;
    }

    return closedAny ? { kind: "closed" } : { kind: "none" };
  }

  /**
   * Recupera a compra Premium pendente da conta autenticada na temporada atual
   * (ex.: depois de fechar o modal ou o navegador). Nunca cria cobranca.
   */
  async getPendingPremiumOrder(userId: string, requestInfo: AuditRequestInfo = {}) {
    const season = await ensureCurrentBattlePassSeasonTx(prisma);
    const entitlement = await prisma.battlePassEntitlement.findUnique({
      where: { userId_seasonId: { userId, seasonId: season.id } }
    });
    if (entitlement?.status === "ACTIVE") {
      return { state: "active" as const, order: null };
    }

    const resolution = await this.resolveOpenPremiumOrder(userId, season.id, requestInfo.requestId);
    switch (resolution.kind) {
      case "pending":
        return { state: "pending" as const, order: resolution.body };
      case "active":
        return { state: "active" as const, order: null };
      case "held":
        return { state: "held" as const, order: null };
      case "unresolved":
        return { state: "unavailable" as const, order: null };
      default:
        return { state: "none" as const, order: null };
    }
  }

  private async createPendingPremiumOrderContext(params: {
    userId: string;
    seasonId: string;
    idempotencyKey: string;
    requestHash: string;
    requestInfo: AuditRequestInfo & { method?: string; path?: string };
  }) {
    const { userId, seasonId, idempotencyKey, requestHash, requestInfo } = params;
    const now = new Date();
    const selectedProvider = getPaymentProvider();

    return prisma.$transaction(async (tx) => {
      // Serializa com outras requisicoes da mesma conta+temporada (qualquer
      // instancia) e rele o estado ja sob o lock.
      await lockBattlePassPremiumPurchaseTx(tx, userId, seasonId);
      const openOrders = await this.findOpenPremiumOrders(tx, userId, seasonId);

      if (openOrders.some((order) => order.status === "approved_held")) {
        throw premiumPaymentHeldError();
      }
      const orderWithCharge = openOrders.find((order) => hasProviderCharge(order.payment));
      if (orderWithCharge?.payment) {
        return {
          kind: "existing" as const,
          body: buildStoredPremiumChargeResponse(orderWithCharge, orderWithCharge.payment)
        };
      }
      // Pedido pendente que nunca recebeu cobranca: reaproveitado. Como o
      // correlationID da Woovi e o ID do pedido, uma nova tentativa de criacao
      // devolve a mesma cobranca em vez de gerar outra.
      const reusableOrder = openOrders.find(
        (order) =>
          order.status === "pending_payment" &&
          order.payment?.provider === selectedProvider.provider &&
          !hasProviderCharge(order.payment)
      );

      const idempotency = await tx.idempotencyKey.create({
        data: {
          scope: battlePassPremiumOrderCreateScope,
          key: idempotencyKey,
          userId,
          requestMethod: requestInfo.method ?? "POST",
          requestPath: requestInfo.path ?? "/battle-pass/premium/order",
          requestHash,
          status: "processing",
          lockedUntil: addMinutes(now, 5),
          expiresAt: addHours(now, 24)
        }
      });

      if (reusableOrder?.payment) {
        return {
          kind: "created" as const,
          idempotencyId: idempotency.id,
          order: reusableOrder,
          payment: reusableOrder.payment
        };
      }

      const orderNumber = await this.generateUniquePremiumOrderNumber(tx, now);
      const order = await tx.order.create({
        data: {
          userId,
          orderNumber,
          status: "pending_payment",
          packageCode: "battle_pass_premium",
          packageName: "Passe de Batalha Premium",
          amountCents: BATTLE_PASS_PREMIUM_PRICE_CENTS,
          currency: "BRL",
          rewardType: BATTLE_PASS_PREMIUM_REWARD_TYPE,
          rewardAmount: BATTLE_PASS_PREMIUM_REWARD_AMOUNT,
          expiresAt: addMinutes(now, 30),
          metadata: {
            source: "battle_pass_premium_order_create",
            battlePassSeasonId: seasonId,
            revenueSource: "BATTLE_PASS"
          }
        }
      });
      const payment = await tx.payment.create({
        data: {
          orderId: order.id,
          userId,
          status: "pending",
          provider: selectedProvider.provider,
          amountCents: BATTLE_PASS_PREMIUM_PRICE_CENTS,
          currency: "BRL"
        }
      });
      const orderWithPayment = await tx.order.update({
        where: { id: order.id },
        data: { paymentId: payment.id }
      });

      await recordPaymentAudit(tx, {
        actorType: "user",
        actorId: userId,
        eventType: "BATTLE_PASS_PREMIUM_ORDER_CREATED_PENDING_PAYMENT",
        entityType: "order",
        entityId: order.id,
        userId,
        orderId: order.id,
        paymentId: payment.id,
        idempotencyKey,
        requestInfo,
        success: true,
        metadata: {
          seasonId,
          idempotencyId: idempotency.id
        }
      });

      return {
        kind: "created" as const,
        idempotencyId: idempotency.id,
        order: orderWithPayment,
        payment
      };
    });
  }

  private async generateUniquePremiumOrderNumber(tx: Prisma.TransactionClient, now: Date) {
    const alphabet = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
    for (let attempt = 0; attempt < 5; attempt += 1) {
      const timestamp = now.getTime().toString(36).toUpperCase();
      const bytes = randomBytes(6);
      let random = "";
      for (let i = 0; i < 6; i += 1) {
        random += alphabet[(bytes[i] ?? 0) % alphabet.length];
      }
      const candidate = `BP-${timestamp}-${random}`;
      const existing = await tx.order.findUnique({
        where: { orderNumber: candidate },
        select: { id: true }
      });
      if (!existing) {
        return candidate;
      }
    }

    throw new AppError(
      500,
      "INTERNAL_SERVER_ERROR",
      "Nao foi possivel gerar um numero de pedido unico para o Passe Premium."
    );
  }

  private async attachPixChargeToPremiumOrder(params: {
    context: { idempotencyId: string; order: { id: string; orderNumber: string; amountCents: number; currency: string; expiresAt: Date | null }; payment: { id: string } };
    user: { id: string; email: string; name: string };
    idempotencyKey: string;
    requestInfo: AuditRequestInfo & { method?: string; path?: string };
  }) {
    const { context, user, idempotencyKey, requestInfo } = params;
    const { order } = context;
    const provider = getPaymentProvider();
    let pixPayment: PixCharge | null;

    try {
      pixPayment = await provider.createPixCharge({
        paymentId: context.payment.id,
        orderId: order.id,
        orderNumber: order.orderNumber,
        amountCents: order.amountCents,
        currency: order.currency,
        payerEmail: user.email,
        payerName: user.name,
        existingCustomerId: null,
        expiresAt: order.expiresAt,
        idempotencyKey
      });
    } catch (error) {
      await prisma.idempotencyKey.update({
        where: { id: context.idempotencyId },
        data: { status: "failed", lockedUntil: null }
      });
      throw error;
    }

    return prisma.$transaction(async (tx) => {
      const paymentWithProvider = pixPayment
        ? await tx.payment.update({
            where: { id: context.payment.id },
            data: {
              provider: pixPayment.provider,
              providerPaymentId: pixPayment.providerPaymentId,
              providerTxid: pixPayment.txid,
              providerLocationId: pixPayment.locationId,
              providerEventId: pixPayment.providerTransactionId,
              pixCopyPaste: pixPayment.pixCopiaECola,
              qrCodeData: pixPayment.qrCodeImage,
              expiresAt: pixPayment.expiresAt,
              rawProviderStatus: pixPayment.status,
              providerPayloadHash: hashRequest({
                providerPaymentId: pixPayment.providerPaymentId,
                status: pixPayment.status,
                statusDetail: pixPayment.statusDetail
              })
            }
          })
        : await tx.payment.findUniqueOrThrow({ where: { id: context.payment.id } });
      const orderForResponse = await tx.order.findUniqueOrThrow({ where: { id: order.id } });

      const responseBody = buildCreateOrderResponse(orderForResponse, paymentWithProvider, {
        status: "pending",
        pixCopiaECola: pixPayment?.pixCopiaECola ?? null,
        qrCodeImage: pixPayment?.qrCodeImage ?? null,
        expiresAt: pixPayment?.expiresAt ?? orderForResponse.expiresAt,
        unavailableReason: pixPayment ? null : "Pagamento Pix indisponível no momento."
      });

      await tx.idempotencyKey.update({
        where: { id: context.idempotencyId },
        data: {
          status: "succeeded",
          responseStatus: 201,
          responseBody,
          lockedUntil: null
        }
      });

      return {
        statusCode: 201,
        body: responseBody
      };
    });
  }

  private async resolveCurrentActiveSeasonTx(tx: BattlePassTx, now = new Date()) {
    const seasons = await tx.battlePassSeason.findMany({
      where: {
        status: "ACTIVE",
        startsAt: { lte: now },
        endsAt: { gt: now }
      },
      orderBy: [{ startsAt: "desc" }]
    });

    if (seasons.length === 0) {
      throw new AppError(
        404,
        "BATTLE_PASS_SEASON_NOT_FOUND",
        "Temporada ativa do Passe de Batalha nao encontrada."
      );
    }

    if (seasons.length > 1) {
      throw new AppError(
        409,
        "BATTLE_PASS_SEASON_CONFLICT",
        "Mais de uma temporada ativa do Passe de Batalha foi encontrada."
      );
    }

    return seasons[0]!;
  }

  private assertPubliclyAvailable(season: { isPubliclyVisible?: boolean }) {
    if (season.isPubliclyVisible === false) {
      throw new AppError(
        503,
        "BATTLE_PASS_UNAVAILABLE",
        "O Passe de Batalha esta em manutencao. Volte em breve."
      );
    }
  }

  private async getCatalogHealthTx(tx: BattlePassTx, seasonId: string): Promise<BattlePassCatalogHealth> {
    const rewards = await tx.battlePassReward.findMany({
      where: { seasonId },
      select: { id: true, level: true, track: true, rewardType: true, itemId: true, quantity: true }
    });

    return this.buildCatalogHealth(rewards);
  }

  private buildCatalogHealth(rewards: BattlePassCatalogReward[]): BattlePassCatalogHealth {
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
    const missingByTrack = (track: BattlePassTrack) =>
      Array.from({ length: BATTLE_PASS_TOTAL_LEVELS }, (_, index) => index + 1)
        .filter((level) => !completeKeys.has(`${level}:${track}`));
    const missingFreeLevels = missingByTrack("FREE");
    const missingPremiumLevels = missingByTrack("PREMIUM");
    const slotCounts = new Map<string, number>();
    const duplicateSlots: Array<{ level: number; track: string; count: number }> = [];
    const invalidRewards: BattlePassCatalogHealth["invalidRewards"] = [];
    const outOfRangeRewards: BattlePassCatalogHealth["outOfRangeRewards"] = [];

    for (const reward of rewards) {
      const key = `${reward.level}:${reward.track}`;
      slotCounts.set(key, (slotCounts.get(key) ?? 0) + 1);

      const reasons: string[] = [];
      if (!isBattlePassLevel(reward.level)) {
        reasons.push("LEVEL_OUT_OF_RANGE");
        outOfRangeRewards.push({
          rewardId: reward.id,
          level: reward.level,
          track: reward.track
        });
      }
      if (!BATTLE_PASS_TRACKS.includes(reward.track as BattlePassTrack)) {
        reasons.push("TRACK_INVALID");
      }
      if (reward.rewardType !== BATTLE_PASS_REWARD_TYPE_ITEM) {
        reasons.push("REWARD_TYPE_INVALID");
      }
      if (reward.itemId <= 0) {
        reasons.push("ITEM_ID_INVALID");
      }
      if (reward.quantity <= 0) {
        reasons.push("QUANTITY_INVALID");
      }

      if (reasons.length > 0) {
        invalidRewards.push({
          rewardId: reward.id,
          level: reward.level,
          track: reward.track,
          reasons
        });
      }
    }

    for (const [key, count] of slotCounts.entries()) {
      if (count <= 1) continue;
      const [level, track] = key.split(":");
      duplicateSlots.push({ level: Number(level), track: track ?? "", count });
    }

    return {
      complete: missingFreeLevels.length === 0 && missingPremiumLevels.length === 0,
      expectedFree: BATTLE_PASS_TOTAL_LEVELS,
      expectedPremium: BATTLE_PASS_TOTAL_LEVELS,
      freeCount: BATTLE_PASS_TOTAL_LEVELS - missingFreeLevels.length,
      premiumCount: BATTLE_PASS_TOTAL_LEVELS - missingPremiumLevels.length,
      missingFreeLevels,
      missingPremiumLevels,
      duplicateSlots,
      invalidRewards,
      outOfRangeRewards
    };
  }

  private buildCatalogLevels(
    rewards: BattlePassCatalogReward[],
    itemsById: Map<number, string>
  ): BattlePassCatalogLevel[] {
    const rewardsBySlot = new Map<string, BattlePassCatalogReward>();
    for (const reward of rewards) {
      rewardsBySlot.set(`${reward.level}:${reward.track}`, reward);
    }

    const serializeSlot = (level: number, track: BattlePassTrack) => {
      const reward = rewardsBySlot.get(`${level}:${track}`);
      if (!reward) return null;

      return {
        rewardId: reward.id,
        itemId: reward.itemId,
        itemName: itemsById.get(reward.itemId) ?? null,
        quantity: reward.quantity,
        rewardType: reward.rewardType,
        track
      };
    };

    return Array.from({ length: BATTLE_PASS_TOTAL_LEVELS }, (_, index) => {
      const level = index + 1;

      return {
        level,
        free: serializeSlot(level, "FREE"),
        premium: serializeSlot(level, "PREMIUM")
      };
    });
  }

  private async assertCatalogCompleteTx(tx: BattlePassTx, seasonId: string) {
    const catalog = await this.getCatalogHealthTx(tx, seasonId);

    if (!catalog.complete) {
      throw new AppError(
        409,
        "BATTLE_PASS_CATALOG_INCOMPLETE",
        "Catalogo do Passe de Batalha incompleto."
      );
    }
  }

  private async findSeasonWithRewardsTx(tx: BattlePassTx, seasonId: string): Promise<BattlePassSeasonWithRewards> {
    const season = await tx.battlePassSeason.findUniqueOrThrow({
      where: { id: seasonId },
      include: {
        rewards: {
          orderBy: [{ level: "asc" }, { track: "asc" }]
        }
      }
    });
    const itemIds = [...new Set(season.rewards.map((reward) => reward.itemId))];
    const items = itemIds.length > 0
      ? await tx.item.findMany({
          where: { id: { in: itemIds } },
          select: { id: true, name: true }
        })
      : [];
    const itemsById = new Map(items.map((item) => [item.id, item.name]));

    return {
      ...season,
      rewards: season.rewards.map((reward) => ({
        ...reward,
        itemName: itemsById.get(reward.itemId) ?? null
      }))
    };
  }

  private async buildStatusTx(
    tx: BattlePassTx,
    userId: string,
    season: { id: string; year: number; month: number; startsAt: Date; endsAt: Date },
    progress: {
      id: string;
      currentXp: number;
      currentLevel: number;
      startedAt: Date;
    } | null
  ) {
    const [rewards, claims, user, entitlement, linkedAccount, catalog] = await Promise.all([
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
      gameDeliveryService.findLinkedGfAccountNameTx(tx, userId),
      this.getCatalogHealthTx(tx, season.id)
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
    const premiumVisible = env.BATTLE_PASS_PREMIUM_ENABLED || premiumActive;
    const gameAccountLinked = Boolean(linkedAccount);
    const progressSummary = calculateBattlePassProgress(progress?.currentXp ?? 0);

    return {
      available: true as const,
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
        startedAt: progress?.startedAt.toISOString() ?? null
      },
      premiumActive,
      premiumPurchaseEnabled: env.BATTLE_PASS_PREMIUM_ENABLED,
      premiumPrice: { amountCents: BATTLE_PASS_PREMIUM_PRICE_CENTS, currency: "BRL" },
      catalog,
      rewardsFree: this.serializeRewards(rewards, "FREE", itemsById, claimMap, {
        discordLinked,
        started,
        currentLevel: progressSummary.currentLevel,
        premiumActive,
        gameAccountLinked
      }),
      rewardsPremium: premiumVisible
        ? this.serializeRewards(rewards, "PREMIUM", itemsById, claimMap, {
            discordLinked,
            started,
            currentLevel: progressSummary.currentLevel,
            premiumActive,
            gameAccountLinked
          })
        : []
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
