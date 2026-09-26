import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { addHours, addMinutes, hashRequest } from "../idempotency/idempotency.utils.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { resolveRewardScaleOptionForClaim } from "./reward-scale.logic.js";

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
  body: {
    optionKey?: string;
    rewardOptionId?: string;
  };
  idempotencyKey: string;
  requestInfo: AuditRequestInfo & {
    method?: string;
    path?: string;
  };
};

const rewardTierClaimScope = "reward_tier_claim";
const defaultOptionKey = "DEFAULT";
const defaultOptionLabel = "Recompensa padrao";
const fixedRewardRanks = [
  { rankKey: "rank_1", rankNumber: 1, label: "Rank 1", requiredPoints: 1000, defaultBoxItemId: 60117 },
  { rankKey: "rank_2", rankNumber: 2, label: "Rank 2", requiredPoints: 3000, defaultBoxItemId: 60118 },
  { rankKey: "rank_3", rankNumber: 3, label: "Rank 3", requiredPoints: 7000, defaultBoxItemId: 60119 },
  { rankKey: "rank_4", rankNumber: 4, label: "Rank 4", requiredPoints: 12000, defaultBoxItemId: 60120 },
  { rankKey: "rank_5", rankNumber: 5, label: "Rank 5", requiredPoints: 20000, defaultBoxItemId: 60121 },
  { rankKey: "rank_6", rankNumber: 6, label: "Rank 6", requiredPoints: 30000, defaultBoxItemId: 60122 },
  { rankKey: "rank_7", rankNumber: 7, label: "Rank 7", requiredPoints: 40000, defaultBoxItemId: 62572 }
] as const;
const fixedRewardRankKeys = fixedRewardRanks.map((rank) => rank.rankKey);

type FixedRewardRankKey = (typeof fixedRewardRanks)[number]["rankKey"];

type CatalogItem = {
  id: number;
  name: string;
  iconName: string;
  itemType?: number | null;
};

type RewardOptionContentRecord = {
  itemId: number;
  quantity: number;
  displayOrder: number;
};

type RewardOptionRecord = {
  id: string | null;
  optionKey: string;
  label: string;
  boxItemId: number;
  isActive: boolean;
  displayOrder: number;
  contents: RewardOptionContentRecord[];
};

type RewardTierRecord = {
  id: string;
  code: string;
  name: string;
  requiredUpTotal: number;
  boxGameItemId: number | null;
  displayOrder: number;
  items: Array<{
    itemName: string;
    itemDescription: string | null;
    gameItemId: string;
    quantity: number;
    displayOrder: number;
  }>;
  options: RewardOptionRecord[];
};

function itemIconUrl(iconName: string | null | undefined) {
  return iconName ? `/icons/${iconName}.png` : null;
}

function toWikiUrl(itemId: number, exists: boolean) {
  return exists ? `/wiki/${itemId}` : null;
}

function toLegacyContentItems(tier: RewardTierRecord): RewardOptionContentRecord[] {
  return tier.items
    .map((item) => {
      const itemId = Number(item.gameItemId);

      return Number.isInteger(itemId) && itemId > 0
        ? {
            itemId,
            quantity: item.quantity,
            displayOrder: item.displayOrder
          }
        : null;
    })
    .filter((item): item is RewardOptionContentRecord => Boolean(item));
}

function getActiveRewardOptions(tier: RewardTierRecord): RewardOptionRecord[] {
  const activeOptions = tier.options.filter((option) => option.isActive);

  if (activeOptions.length > 0) {
    return activeOptions.map((option) =>
      option.contents.length > 0
        ? option
        : { ...option, contents: toLegacyContentItems(tier) }
    );
  }

  if (!tier.boxGameItemId) {
    return [];
  }

  return [
    {
      id: null,
      optionKey: defaultOptionKey,
      label: defaultOptionLabel,
      boxItemId: tier.boxGameItemId,
      isActive: true,
      displayOrder: 0,
      contents: toLegacyContentItems(tier)
    }
  ];
}

function getAllRewardOptions(tier: RewardTierRecord): RewardOptionRecord[] {
  return tier.options.length > 0 ? tier.options : getActiveRewardOptions(tier);
}

export function calculateRewardCycleCarryOver(accumulatedUp: number, finalThreshold: number) {
  return Math.max(accumulatedUp - finalThreshold, 0);
}

function getFixedRewardRank(code: string) {
  return fixedRewardRanks.find((rank) => rank.rankKey === code);
}

function getRewardRankNumber(tier: RewardTierRecord) {
  return getFixedRewardRank(tier.code)?.rankNumber ?? tier.displayOrder;
}

function getAdminRewardOptions(tier: RewardTierRecord): RewardOptionRecord[] {
  const allOptions = getAllRewardOptions(tier);
  const configuredOptions = allOptions.filter((option) => {
    const optionKey = option.optionKey.toUpperCase();

    return optionKey === "A" || optionKey === "B";
  });

  if (configuredOptions.length > 0) {
    return configuredOptions;
  }

  const fallbackOption = allOptions[0];

  return fallbackOption
    ? [
        {
          ...fallbackOption,
          optionKey: "A",
          label: fallbackOption.label === defaultOptionLabel ? "Opcao A" : fallbackOption.label,
          displayOrder: fallbackOption.displayOrder > 0 ? fallbackOption.displayOrder : 1
        }
      ]
    : [];
}

function getAdminRewardTierMode(options: RewardOptionRecord[]) {
  const keys = new Set(options.map((option) => option.optionKey.toUpperCase()));

  return keys.has("A") && keys.has("B") ? "CHOICE" : "SINGLE";
}

function toPublicTier(tier: RewardTierRecord, itemsById: Map<number, CatalogItem>) {
  const options = getActiveRewardOptions(tier).map((option) => {
    const box = itemsById.get(option.boxItemId);

    return {
      id: option.id,
      optionKey: option.optionKey,
      label: option.label,
      boxItemId: option.boxItemId,
      boxName: box?.name ?? `Item #${option.boxItemId}`,
      boxIconUrl: itemIconUrl(box?.iconName),
      wikiUrl: toWikiUrl(option.boxItemId, Boolean(box)),
      existsInWiki: Boolean(box),
      contents: option.contents.map((content) => {
        const item = itemsById.get(content.itemId);

        return {
          itemId: content.itemId,
          name: item?.name ?? `Item #${content.itemId}`,
          iconUrl: itemIconUrl(item?.iconName),
          quantity: content.quantity,
          displayOrder: content.displayOrder,
          wikiUrl: toWikiUrl(content.itemId, Boolean(item)),
          existsInWiki: Boolean(item)
        };
      })
    };
  });

  return {
    code: tier.code,
    name: tier.name,
    requiredUpTotal: tier.requiredUpTotal,
    displayOrder: tier.displayOrder,
    options,
    items: options[0]?.contents.map((item) => ({
      itemName: item.name,
      itemDescription: null,
      gameItemId: String(item.itemId),
      quantity: item.quantity,
      displayOrder: item.displayOrder
    })) ?? []
  };
}

function toAdminTierConfig(tier: RewardTierRecord) {
  const options = getAdminRewardOptions(tier);

  return {
    rankKey: tier.code,
    rankNumber: getRewardRankNumber(tier),
    label: tier.name,
    requiredPoints: tier.requiredUpTotal,
    mode: getAdminRewardTierMode(options),
    options: options.map((option, index) => ({
      optionKey: option.optionKey.toUpperCase(),
      label: option.label,
      boxItemId: option.boxItemId,
      active: option.isActive,
      order: option.displayOrder > 0 ? option.displayOrder : index + 1
    }))
  };
}

type ActiveRewardUsersQueryInput = {
  page: number;
  pageSize: number;
  search?: string;
  rank?: string;
  minPoints?: number;
  maxPoints?: number;
  pendingReward?: boolean;
  sortBy: "username" | "email" | "mid" | "points" | "currentRank" | "pendingRewards" | "updatedAt";
  sortDirection: "asc" | "desc";
};

function getRankState(points: number, tiers: Array<{ code: string; requiredUpTotal: number }>) {
  const reached = tiers.filter((tier) => points >= tier.requiredUpTotal);
  const current = reached[reached.length - 1] ?? null;
  const next = tiers.find((tier) => tier.requiredUpTotal > points) ?? null;

  return {
    currentRank: current ? getFixedRewardRank(current.code)?.rankNumber ?? 0 : 0,
    currentRankKey: current?.code ?? null,
    nextRank: next ? getFixedRewardRank(next.code)?.rankNumber ?? null : null,
    nextRankPoints: next?.requiredUpTotal ?? null,
    progressPercentage: next
      ? Math.min(Number(((points / next.requiredUpTotal) * 100).toFixed(2)), 100)
      : 100
  };
}

function normalizeRankFilter(rank: string | undefined) {
  if (!rank) {
    return null;
  }

  const normalized = rank.trim().toLowerCase();
  const numeric = Number.parseInt(normalized.replace(/^rank_/, ""), 10);

  return Number.isInteger(numeric) && numeric >= 0 ? numeric : null;
}

function isClaimResponse(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && "claim" in value);
}

export class UserRewardCycleService {
  private async ensureFixedRewardScaleTiersTx(tx: RewardTx) {
    const tiers = await tx.rewardTier.findMany({
      where: {
        code: {
          in: fixedRewardRankKeys
        }
      },
      include: {
        options: true
      }
    });
    const tiersByCode = new Map(tiers.map((tier) => [tier.code, tier]));

    for (const rank of fixedRewardRanks) {
      const tier = tiersByCode.get(rank.rankKey);

      if (!tier) {
        const createdTier = await tx.rewardTier.create({
          data: {
            code: rank.rankKey,
            name: rank.label,
            requiredUpTotal: rank.requiredPoints,
            boxGameItemId: rank.defaultBoxItemId,
            displayOrder: rank.rankNumber,
            isActive: true
          }
        });

        await tx.rewardTierOption.create({
          data: {
            rewardTierId: createdTier.id,
            optionKey: "A",
            label: "Opcao A",
            boxItemId: rank.defaultBoxItemId,
            isActive: true,
            displayOrder: 1
          }
        });
        continue;
      }

      const optionA = tier.options.find((option) => option.optionKey.toUpperCase() === "A");
      const defaultOption = tier.options.find(
        (option) => option.optionKey.toUpperCase() === defaultOptionKey
      );

      if (!optionA && defaultOption) {
        await tx.rewardTierOption.update({
          where: {
            id: defaultOption.id
          },
          data: {
            optionKey: "A",
            label: defaultOption.label === defaultOptionLabel ? "Opcao A" : defaultOption.label,
            displayOrder: defaultOption.displayOrder > 0 ? defaultOption.displayOrder : 1
          }
        });
        continue;
      }

      if (!optionA && tier.options.length === 0 && tier.boxGameItemId) {
        await tx.rewardTierOption.create({
          data: {
            rewardTierId: tier.id,
            optionKey: "A",
            label: "Opcao A",
            boxItemId: tier.boxGameItemId,
            isActive: true,
            displayOrder: 1
          }
        });
        continue;
      }

      if (optionA && defaultOption) {
        await tx.rewardTierOption.update({
          where: {
            id: defaultOption.id
          },
          data: {
            isActive: false
          }
        });
      }
    }
  }

  private async getCatalogItemsForTiers(tx: RewardTx, tiers: RewardTierRecord[]) {
    const itemIds = new Set<number>();

    for (const tier of tiers) {
      // Usa getActiveRewardOptions (nao getAllRewardOptions): e a MESMA funcao que
      // toPublicTier usa para montar option.contents, incluindo o fallback para
      // reward_tier_items (toLegacyContentItems) quando a option nao tem linhas
      // proprias em RewardTierOptionContent - que e o caso de todo rank configurado
      // ate hoje pela ferramenta externa. Sem isso, os itemIds de reward_tier_items
      // nunca eram coletados aqui, o catalogo ficava sem essas entradas, e
      // toPublicTier caia no fallback "Item #ID" / icone quebrado mesmo com o item
      // existindo na tabela items.
      for (const option of getActiveRewardOptions(tier)) {
        itemIds.add(option.boxItemId);
        for (const content of option.contents) {
          itemIds.add(content.itemId);
        }
      }
    }

    if (itemIds.size === 0) {
      return new Map<number, CatalogItem>();
    }

    const items = await tx.item.findMany({
      where: {
        id: {
          in: [...itemIds]
        }
      },
      select: {
        id: true,
        name: true,
        iconName: true,
        itemType: true
      }
    });

    return new Map(items.map((item) => [item.id, item]));
  }

  async getPublicTiers() {
    return prisma.$transaction(async (tx) => {
      const tiers = await tx.rewardTier.findMany({
        where: {
          isActive: true
        },
        include: {
          options: {
            orderBy: {
              displayOrder: "asc"
            },
            include: {
              contents: {
                orderBy: {
                  displayOrder: "asc"
                },
                select: {
                  itemId: true,
                  quantity: true,
                  displayOrder: true
                }
              }
            }
          },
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
        },
        // Beta: expoe apenas os N primeiros ranks (ver REWARD_SCALE_VISIBLE_TIERS_LIMIT).
        // Ranks acima do limite continuam no banco, apenas ocultos da API.
        take: env.REWARD_SCALE_VISIBLE_TIERS_LIMIT
      });
      const itemsById = await this.getCatalogItemsForTiers(tx, tiers);

      return {
        tiers: tiers.map((tier) => toPublicTier(tier, itemsById))
      };
    });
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
            options: {
              orderBy: {
                displayOrder: "asc"
              },
              include: {
                contents: {
                  orderBy: {
                    displayOrder: "asc"
                  },
                  select: {
                    itemId: true,
                    quantity: true,
                    displayOrder: true
                  }
                }
              }
            },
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
          },
          // Beta: mesma limitacao de getPublicTiers (REWARD_SCALE_VISIBLE_TIERS_LIMIT).
          take: env.REWARD_SCALE_VISIBLE_TIERS_LIMIT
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
      const itemsById = await this.getCatalogItemsForTiers(tx, tiers);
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
          const publicTier = toPublicTier(tier, itemsById);

          return {
            ...publicTier,
            claimedAt: claim?.claimedAt?.toISOString() ?? null,
            selectedOptionKey: claim?.rewardOptionKey ?? null,
            selectedRewardOptionId: claim?.rewardOptionId ?? null,
            selectedBoxItemId: claim?.rewardBoxItemId ?? null,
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

  async getAdminRewardScaleConfig() {
    return prisma.$transaction(async (tx) => {
      await this.ensureFixedRewardScaleTiersTx(tx);
      const tiers = await tx.rewardTier.findMany({
        where: {
          code: {
            in: fixedRewardRankKeys
          }
        },
        include: {
          options: {
            orderBy: {
              displayOrder: "asc"
            },
            include: {
              contents: {
                orderBy: {
                  displayOrder: "asc"
                },
                select: {
                  itemId: true,
                  quantity: true,
                  displayOrder: true
                }
              }
            }
          },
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
        tiers: tiers.map((tier) => toAdminTierConfig(tier))
      };
    });
  }

  async getAdminActiveRewardUsers(query: ActiveRewardUsersQueryInput) {
    return prisma.$transaction(async (tx) => {
      await this.ensureFixedRewardScaleTiersTx(tx);

      const tiers = await tx.rewardTier.findMany({
        where: {
          isActive: true,
          code: {
            in: fixedRewardRankKeys
          }
        },
        orderBy: {
          requiredUpTotal: "asc"
        },
        select: {
          id: true,
          code: true,
          requiredUpTotal: true
        }
      });

      const where: Prisma.UserRewardCycleWhereInput = {
        status: "active",
        accumulatedUp: {
          gt: 0,
          ...(query.minPoints === undefined ? {} : { gte: query.minPoints }),
          ...(query.maxPoints === undefined ? {} : { lte: query.maxPoints })
        },
        ...(query.search
          ? {
              user: {
                OR: [
                  { name: { contains: query.search, mode: "insensitive" } },
                  { email: { contains: query.search, mode: "insensitive" } },
                  {
                    gameAccounts: {
                      some: { gameLogin: { contains: query.search, mode: "insensitive" } }
                    }
                  }
                ]
              }
            }
          : {})
      };

      const cycles = await tx.userRewardCycle.findMany({
        where,
        include: {
          user: {
            select: {
              id: true,
              name: true,
              email: true,
              gameAccounts: {
                take: 1,
                orderBy: { createdAt: "asc" },
                select: { gameLogin: true }
              }
            }
          },
          claims: {
            include: {
              rewardTier: {
                select: {
                  code: true
                }
              }
            }
          }
        }
      });

      const rankFilter = normalizeRankFilter(query.rank);
      const rows = cycles
        .map((cycle) => {
          const rankState = getRankState(cycle.accumulatedUp, tiers);
          const claimedRanks = cycle.claims
            .flatMap((claim) => {
              const rankNumber = getFixedRewardRank(claim.rewardTier.code)?.rankNumber;

              return rankNumber ? [rankNumber] : [];
            })
            .sort((a, b) => a - b);
          const eligibleRankCount = tiers.filter(
            (tier) => cycle.accumulatedUp >= tier.requiredUpTotal
          ).length;
          const pendingRewards = Math.max(eligibleRankCount - claimedRanks.length, 0);

          return {
            userId: cycle.userId,
            username: cycle.user.name,
            mid: cycle.user.gameAccounts[0]?.gameLogin ?? null,
            email: cycle.user.email,
            characterName: null,
            points: cycle.accumulatedUp,
            ...rankState,
            claimedRanks,
            pendingRewards,
            updatedAt: cycle.updatedAt.toISOString(),
            currentCycle: String(cycle.cycleNumber),
            cycleStartedAt: cycle.startedAt
          };
        })
        .filter((row) => rankFilter === null || row.currentRank === rankFilter)
        .filter((row) =>
          query.pendingReward === undefined
            ? true
            : query.pendingReward
              ? row.pendingRewards > 0
              : row.pendingRewards === 0
        );

      const direction = query.sortDirection === "asc" ? 1 : -1;
      rows.sort((a, b) => {
        const left = a[query.sortBy];
        const right = b[query.sortBy];

        if (typeof left === "number" && typeof right === "number") {
          return (left - right) * direction;
        }

        return String(left ?? "").localeCompare(String(right ?? "")) * direction;
      });

      const totalItems = rows.length;
      const start = (query.page - 1) * query.pageSize;
      const items = rows.slice(start, start + query.pageSize).map(({ cycleStartedAt, ...row }) => row);
      const byRank = Object.fromEntries(fixedRewardRankKeys.map((key) => [key, 0])) as Record<
        FixedRewardRankKey,
        number
      >;
      let totalPoints = 0;
      let pendingRewards = 0;
      let earliestCycleStart: Date | null = null;

      for (const row of rows) {
        totalPoints += row.points;
        pendingRewards += row.pendingRewards;

        if (row.currentRankKey && row.currentRankKey in byRank) {
          byRank[row.currentRankKey as FixedRewardRankKey] += 1;
        }

        if (!earliestCycleStart || row.cycleStartedAt < earliestCycleStart) {
          earliestCycleStart = row.cycleStartedAt;
        }
      }

      const latestReset = await tx.userRewardCycle.findFirst({
        where: {
          resetAt: {
            not: null
          }
        },
        orderBy: {
          resetAt: "desc"
        },
        select: {
          resetAt: true
        }
      });

      return {
        items,
        summary: {
          activeUsers: totalItems,
          totalPoints,
          pendingRewards,
          byRank,
          currentCycle: rows[0]?.currentCycle ?? null,
          cycleStartedAt: earliestCycleStart?.toISOString() ?? null,
          lastResetAt: latestReset?.resetAt?.toISOString() ?? null
        },
        pagination: {
          page: query.page,
          pageSize: query.pageSize,
          totalItems,
          totalPages: Math.ceil(totalItems / query.pageSize)
        }
      };
    });
  }

  async replaceAdminRewardScaleConfig(input: {
    adminUserId: string | null;
    requestInfo: AuditRequestInfo;
    tiers: Array<{
      rankKey: FixedRewardRankKey;
      mode: "SINGLE" | "CHOICE";
      options: Array<{
        optionKey: string;
        label: string;
        boxItemId: number;
        active: boolean;
        order?: number;
      }>;
    }>;
  }) {
    return prisma.$transaction(async (tx) => {
      await this.ensureFixedRewardScaleTiersTx(tx);
      const rankKeys = input.tiers.map((tier) => tier.rankKey);

      if (new Set(rankKeys).size !== rankKeys.length) {
        throw new AppError(400, "BAD_REQUEST", "Rank duplicado na configuracao.");
      }

      const beforeTiers = await tx.rewardTier.findMany({
        where: {
          code: {
            in: rankKeys
          }
        },
        include: {
          options: {
            orderBy: {
              displayOrder: "asc"
            },
            include: {
              contents: {
                orderBy: {
                  displayOrder: "asc"
                },
                select: {
                  itemId: true,
                  quantity: true,
                  displayOrder: true
                }
              }
            }
          },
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

      if (beforeTiers.length !== rankKeys.length) {
        throw new AppError(404, "NOT_FOUND", "Um ou mais ranks nao foram encontrados.");
      }

      const before = beforeTiers.map((tier) => toAdminTierConfig(tier));
      const tiersByRankKey = new Map(beforeTiers.map((tier) => [tier.code, tier]));

      for (const tierInput of input.tiers) {
        const tier = tiersByRankKey.get(tierInput.rankKey);
        const optionKeys = tierInput.options.map((option) => option.optionKey.trim().toUpperCase());
        const firstOption = tierInput.options[0];

        if (!tier) {
          throw new AppError(404, "NOT_FOUND", "Rank nao encontrado.");
        }

        await tx.rewardTierOption.updateMany({
          where: {
            rewardTierId: tier.id,
            optionKey: {
              notIn: optionKeys
            }
          },
          data: {
            isActive: false
          }
        });

        if (firstOption) {
          await tx.rewardTier.update({
            where: {
              id: tier.id
            },
            data: {
              boxGameItemId: firstOption.boxItemId
            }
          });
        }

        for (const [index, optionInput] of tierInput.options.entries()) {
          const optionKey = optionInput.optionKey.trim().toUpperCase();
          await tx.rewardTierOption.upsert({
            where: {
              rewardTierId_optionKey: {
                rewardTierId: tier.id,
                optionKey
              }
            },
            update: {
              label: optionInput.label,
              boxItemId: optionInput.boxItemId,
              isActive: optionInput.active,
              displayOrder: optionInput.order ?? index + 1
            },
            create: {
              rewardTierId: tier.id,
              optionKey,
              label: optionInput.label,
              boxItemId: optionInput.boxItemId,
              isActive: optionInput.active,
              displayOrder: optionInput.order ?? index + 1
            }
          });
        }
      }

      const afterTiers = await tx.rewardTier.findMany({
        where: {
          code: {
            in: rankKeys
          }
        },
        include: {
          options: {
            orderBy: {
              displayOrder: "asc"
            },
            include: {
              contents: {
                orderBy: {
                  displayOrder: "asc"
                },
                select: {
                  itemId: true,
                  quantity: true,
                  displayOrder: true
                }
              }
            }
          },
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
      const after = afterTiers.map((tier) => toAdminTierConfig(tier));

      await recordPaymentAudit(tx, {
        actorType: "admin_future",
        actorId: input.adminUserId,
        eventType: "ADMIN_REWARD_SCALE_CONFIG_REPLACED",
        entityType: "reward_tier",
        userId: null,
        requestInfo: input.requestInfo,
        success: true,
        metadata: {
          rankKeys,
          before,
          after
        }
      });

      return {
        tiers: after
      };
    });
  }

  async addProgressFromPaymentTx(tx: RewardTx, input: AddProgressInput) {
    return this.addProgressFromSourceTx(tx, {
      ...input,
      sourceType: "payment_purchase",
      sourceId: input.walletTransactionId
    });
  }

  async addProgressFromSourceTx(tx: RewardTx, input: AddProgressInput & {
    sourceType: "payment_purchase" | "manual_external_purchase";
    sourceId: string;
  }) {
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
        event: existingEvent,
        previousAccumulatedUp: null,
        newAccumulatedUp: null,
        cycleNumber: null
      };
    }

    let cycle = await this.getOrCreateActiveCycleTx(tx, input.userId);
    if (input.sourceType === "manual_external_purchase") {
      await tx.$queryRaw`SELECT "id" FROM "user_reward_cycles" WHERE "id" = ${cycle.id}::uuid FOR UPDATE`;
      cycle = await tx.userRewardCycle.findUniqueOrThrow({ where: { id: cycle.id } });
    }
    const event = await tx.userRewardCycleProgressEvent.create({
      data: {
        userId: input.userId,
        userRewardCycleId: cycle.id,
        walletTransactionId: input.walletTransactionId,
        paymentId: input.paymentId ?? null,
        orderId: input.orderId ?? null,
        amountUp: input.amountUp,
        sourceType: input.sourceType,
        sourceId: input.sourceId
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
      event,
      previousAccumulatedUp: cycle.accumulatedUp,
      newAccumulatedUp: cycle.accumulatedUp + input.amountUp,
      cycleNumber: cycle.cycleNumber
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
      tier: { id: string; code: string };
      option: {
        id: string | null;
        optionKey: string;
        label: string;
        boxItemId: number;
      };
      idempotencyKey: string | null;
      requestInfo?: AuditRequestInfo;
      now: Date;
    }
  ) {
    const { userId, cycle, tier, option, idempotencyKey, requestInfo, now } = input;

    const claim = await tx.userRewardTierClaim.create({
      data: {
        userId,
        userRewardCycleId: cycle.id,
        rewardTierId: tier.id,
        rewardOptionId: option.id,
        rewardOptionKey: option.optionKey,
        rewardOptionLabel: option.label,
        rewardBoxItemId: option.boxItemId,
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
      itemId: option.boxItemId,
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
      option?: {
        id: string | null;
        optionKey: string;
        label: string;
        boxItemId: number;
      };
      idempotencyKey: string | null;
      requestInfo?: AuditRequestInfo;
      now: Date;
    }
  ) {
    const { userId, cycle, tier, option, idempotencyKey, requestInfo, now } = input;

    const claim = await tx.userRewardTierClaim.create({
      data: {
        userId,
        userRewardCycleId: cycle.id,
        rewardTierId: tier.id,
        rewardOptionId: option?.id ?? null,
        rewardOptionKey: option?.optionKey ?? null,
        rewardOptionLabel: option?.label ?? null,
        rewardBoxItemId: option?.boxItemId ?? null,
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
            options: {
              orderBy: {
                displayOrder: "asc"
              },
              include: {
                contents: {
                  orderBy: {
                    displayOrder: "asc"
                  },
                  select: {
                    itemId: true,
                    quantity: true,
                    displayOrder: true
                  }
                }
              }
            },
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

        const activeOptions = getActiveRewardOptions(tier);
        const optionResolution = resolveRewardScaleOptionForClaim(
          getAllRewardOptions(tier),
          {
            optionKey: input.body.optionKey,
            rewardOptionId: input.body.rewardOptionId
          }
        );

        if (!optionResolution.ok && optionResolution.reason === "NO_ACTIVE_OPTIONS") {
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
            reason: "missing_reward_option",
            metadata: {
              tierCode: tier.code
            }
          });
          throw new AppError(409, "CONFLICT", "Recompensa indisponivel no momento.");
        }

        if (
          !optionResolution.ok &&
          (optionResolution.reason === "OPTION_NOT_FOUND" ||
            optionResolution.reason === "OPTION_INACTIVE")
        ) {
          await recordPaymentAudit(tx, {
            actorType: "user",
            actorId: input.userId,
            eventType: "REWARD_TIER_CLAIM_REJECTED_INVALID_OPTION",
            entityType: "reward_tier",
            entityId: tier.id,
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
            requestInfo: input.requestInfo,
            success: false,
            reason: "reward_option_not_found_for_tier",
            metadata: {
              tierCode: tier.code,
              optionKey: input.body.optionKey,
              rewardOptionId: input.body.rewardOptionId
            }
          });
          throw new AppError(400, "BAD_REQUEST", "Opcao de recompensa invalida para este rank.");
        }

        if (!optionResolution.ok) {
          await recordPaymentAudit(tx, {
            actorType: "user",
            actorId: input.userId,
            eventType: "REWARD_TIER_CLAIM_REJECTED_OPTION_REQUIRED",
            entityType: "reward_tier",
            entityId: tier.id,
            userId: input.userId,
            idempotencyKey: input.idempotencyKey,
            requestInfo: input.requestInfo,
            success: false,
            reason: "reward_option_required",
            metadata: {
              tierCode: tier.code,
              activeOptionCount: activeOptions.length
            }
          });
          throw new AppError(400, "BAD_REQUEST", "Escolha uma opcao de recompensa para este rank.");
        }
        const selectedOption = optionResolution.option;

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
            code: tier.code
          },
          option: {
            id: selectedOption.id,
            optionKey: selectedOption.optionKey,
            label: selectedOption.label,
            boxItemId: selectedOption.boxItemId
          },
          idempotencyKey: input.idempotencyKey,
          requestInfo: input.requestInfo,
          now
        });
        const itemsById = await this.getCatalogItemsForTiers(tx, [tier]);

        const responseBody = {
          claim: {
            id: claimWithDelivery.id,
            status: claimWithDelivery.status,
            deliveryStatus: claimWithDelivery.deliveryStatus,
            claimedAt: claimWithDelivery.claimedAt?.toISOString() ?? null,
            selectedOptionKey: claimWithDelivery.rewardOptionKey,
            selectedRewardOptionId: claimWithDelivery.rewardOptionId,
            selectedBoxItemId: claimWithDelivery.rewardBoxItemId
          },
          tier: toPublicTier(tier, itemsById),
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
            rewardDeliveryId: rewardDelivery.id,
            rewardOptionId: selectedOption.id,
            rewardOptionKey: selectedOption.optionKey,
            rewardBoxItemId: selectedOption.boxItemId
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
          },
          include: {
            options: {
              orderBy: {
                displayOrder: "asc"
              },
              include: {
                contents: {
                  orderBy: {
                    displayOrder: "asc"
                  },
                  select: {
                    itemId: true,
                    quantity: true,
                    displayOrder: true
                  }
                }
              }
            },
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

        const activeOptions = getActiveRewardOptions(tier);
        const defaultOption =
          activeOptions.find((option) => option.optionKey === defaultOptionKey) ??
          activeOptions[0] ??
          null;

        const { shouldCompleteCycle } = await this.createReconciliationClaimTx(tx, {
          userId: input.userId,
          cycle,
          tier: {
            id: tier.id,
            code: tier.code
          },
          option: defaultOption
            ? {
                id: defaultOption.id,
                optionKey: defaultOption.optionKey,
                label: defaultOption.label,
                boxItemId: defaultOption.boxItemId
              }
            : undefined,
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

  // Lista os itens de preview (site) configurados para um rank. Retorna array vazio
  // se nenhum item foi configurado ainda (nao e um erro).
  async listTierItems(tierCode: string) {
    const tier = await prisma.rewardTier.findUnique({
      where: { code: tierCode },
      select: { id: true, code: true }
    });

    if (!tier) {
      throw new AppError(404, "NOT_FOUND", "Rank nao encontrado.");
    }

    const items = await prisma.rewardTierItem.findMany({
      where: { rewardTierId: tier.id },
      orderBy: { displayOrder: "asc" }
    });

    return {
      tierCode: tier.code,
      items: items.map((item) => ({
        id: item.id,
        itemName: item.itemName,
        itemDescription: item.itemDescription,
        gameItemId: item.gameItemId,
        quantity: item.quantity,
        displayOrder: item.displayOrder
      }))
    };
  }

  // Cria (sem id) ou atualiza (com id) UM item de preview de um rank. Usado pela
  // ferramenta externa para gerenciar item a item (diferente de replaceAdminTierItems,
  // que substitui a lista inteira via painel admin cookie-based).
  async upsertTierItem(input: {
    tierCode: string;
    id?: string;
    itemName: string;
    itemDescription?: string;
    gameItemId: string;
    quantity: number;
    displayOrder: number;
  }) {
    const tier = await prisma.rewardTier.findUnique({
      where: { code: input.tierCode },
      select: { id: true, code: true }
    });

    if (!tier) {
      throw new AppError(404, "NOT_FOUND", "Rank nao encontrado.");
    }

    if (input.id) {
      const existing = await prisma.rewardTierItem.findUnique({
        where: { id: input.id },
        select: { id: true, rewardTierId: true }
      });

      if (!existing || existing.rewardTierId !== tier.id) {
        throw new AppError(404, "NOT_FOUND", "Item nao encontrado neste rank.");
      }

      const updated = await prisma.rewardTierItem.update({
        where: { id: input.id },
        data: {
          itemName: input.itemName,
          itemDescription: input.itemDescription ?? null,
          gameItemId: input.gameItemId,
          quantity: input.quantity,
          displayOrder: input.displayOrder
        }
      });

      return { tierCode: tier.code, item: updated };
    }

    const created = await prisma.rewardTierItem.create({
      data: {
        rewardTierId: tier.id,
        itemName: input.itemName,
        itemDescription: input.itemDescription ?? null,
        gameItemId: input.gameItemId,
        quantity: input.quantity,
        displayOrder: input.displayOrder
      }
    });

    return { tierCode: tier.code, item: created };
  }

  // Remove UM item de preview de um rank. 404 se o item nao existir ou pertencer a
  // outro rank.
  async deleteTierItem(input: { tierCode: string; id: string }) {
    const tier = await prisma.rewardTier.findUnique({
      where: { code: input.tierCode },
      select: { id: true, code: true }
    });

    if (!tier) {
      throw new AppError(404, "NOT_FOUND", "Rank nao encontrado.");
    }

    const existing = await prisma.rewardTierItem.findUnique({
      where: { id: input.id },
      select: { id: true, rewardTierId: true }
    });

    if (!existing || existing.rewardTierId !== tier.id) {
      throw new AppError(404, "NOT_FOUND", "Item nao encontrado neste rank.");
    }

    await prisma.rewardTierItem.delete({ where: { id: input.id } });

    return { tierCode: tier.code, id: input.id };
  }

  // Reset em massa (ferramenta administrativa): encerra TODOS os ciclos ativos e
  // abre um novo ciclo zerado para cada usuario afetado. SEM carry-over — inicia um
  // novo ciclo mensal do zero, inclusive para quem tinha pontos de sobra. Operacao
  // irreversivel; o guard de confirmationCode fica na camada do controller.
  async resetAllActiveCycles(input: {
    adminUserId: string | null;
    requestInfo: AuditRequestInfo;
    reason?: string | null;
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
          cycleNumber: true,
          accumulatedUp: true,
          claims: {
            select: {
              id: true
            }
          }
        }
      });
      const resettableCycles = activeCycles.filter(
        (cycle) => cycle.accumulatedUp > 0 || cycle.claims.length > 0
      );
      const pointsCleared = resettableCycles.reduce(
        (total, cycle) => total + cycle.accumulatedUp,
        0
      );
      const claimsReset = resettableCycles.reduce(
        (total, cycle) => total + cycle.claims.length,
        0
      );
      const previousCycle = resettableCycles.length > 0
        ? String(Math.max(...resettableCycles.map((cycle) => cycle.cycleNumber)))
        : null;
      const newCycle = resettableCycles.length > 0
        ? String(Math.max(...resettableCycles.map((cycle) => cycle.cycleNumber + 1)))
        : null;

      if (resettableCycles.length > 0) {
        await tx.userRewardCycle.updateMany({
          where: {
            id: {
              in: resettableCycles.map((cycle) => cycle.id)
            }
          },
          data: {
            status: "completed",
            completedAt: now,
            resetAt: now
          }
        });

        await tx.userRewardCycle.createMany({
          data: resettableCycles.map((cycle) => ({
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
          affectedCycles: resettableCycles.length,
          pointsCleared,
          claimsReset,
          resetAt: now.toISOString(),
          reason: input.reason ?? null
        }
      });

      return {
        affectedUsers: resettableCycles.length,
        previousCycle,
        newCycle,
        resetAt: now.toISOString(),
        summary: {
          pointsCleared,
          claimsReset
        }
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
          resetAt: now.toISOString(),
          previous: {
            points: 0,
            rank: 0,
            claimedRanks: [] as number[]
          },
          current: {
            points: created.accumulatedUp,
            rank: 0,
            claimedRanks: [] as number[]
          }
        };
      }

      // Serializa contra claims/progresso concorrentes do mesmo ciclo (mesma trava do claim).
      await tx.$queryRaw`SELECT "id" FROM "user_reward_cycles" WHERE "id" = ${activeCycle.id}::uuid FOR UPDATE`;
      const cycle = await tx.userRewardCycle.findUniqueOrThrow({ where: { id: activeCycle.id } });

      const activeTiers = await tx.rewardTier.findMany({
        where: {
          isActive: true
        },
        orderBy: {
          requiredUpTotal: "asc"
        },
        select: {
          code: true,
          requiredUpTotal: true
        }
      });
      const lastTier = activeTiers[activeTiers.length - 1] ?? null;
      const finalThreshold = lastTier?.requiredUpTotal ?? 0;
      const claims = await tx.userRewardTierClaim.findMany({
        where: {
          userRewardCycleId: cycle.id
        },
        include: {
          rewardTier: {
            select: {
              code: true
            }
          }
        }
      });
      const claimedRanks = claims
        .flatMap((claim) => {
          const rankNumber = getFixedRewardRank(claim.rewardTier.code)?.rankNumber;

          return rankNumber ? [rankNumber] : [];
        })
        .sort((a, b) => a - b);
      const previousRankState = getRankState(cycle.accumulatedUp, activeTiers);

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
          accumulatedUp: 0,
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
          carryOverUp: 0,
          reason: "admin_single_reset_zero"
        }
      });

      return {
        previousCycleNumber: cycle.cycleNumber,
        nextCycleNumber: createdNextCycle.cycleNumber,
        resetAt: now.toISOString(),
        previous: {
          points: cycle.accumulatedUp,
          rank: previousRankState.currentRank,
          claimedRanks
        },
        current: {
          points: createdNextCycle.accumulatedUp,
          rank: 0,
          claimedRanks: [] as number[]
        }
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
