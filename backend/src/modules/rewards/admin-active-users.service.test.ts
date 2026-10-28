import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { prisma } from "../../database/prisma.js";
import { userRewardCycleService } from "./reward-cycle.service.js";

const tiers = Array.from({ length: 7 }, (_, index) => ({
  id: `tier-${index + 1}`,
  code: `rank_${index + 1}`,
  requiredUpTotal: [1000, 3000, 7000, 12000, 20000, 30000, 40000][index]!,
  boxGameItemId: 60000 + index,
  displayOrder: index + 1,
  isActive: true,
  options: [
    {
      id: `option-${index + 1}`,
      optionKey: "A",
      label: "Opcao A",
      boxItemId: 60000 + index,
      isActive: true,
      displayOrder: 1
    }
  ]
}));

test("active-users filtra ciclos zerados antes de busca, contagem e paginacao", async () => {
  let capturedWhere: unknown = null;
  let rewardTierCalls = 0;

  const tx = {
    rewardTier: {
      findMany: async () => {
        rewardTierCalls += 1;
        return tiers;
      }
    },
    rewardTierOption: {
      create: async () => {
        throw new Error("unexpected rewardTierOption.create");
      },
      update: async () => {
        throw new Error("unexpected rewardTierOption.update");
      }
    },
    userRewardCycle: {
      findMany: async ({ where }: { where: unknown }) => {
        capturedWhere = where;
        return [];
      },
      findFirst: async () => null
    }
  };

  // O PrismaClient expoe $transaction por proxy (o descritor proprio tem value
  // undefined), entao mock.method recusa; mock.property troca o valor e restaura.
  const transaction = mock.fn(async (callback: (client: typeof tx) => Promise<unknown>) => callback(tx));
  mock.property(prisma, "$transaction", transaction as unknown as typeof prisma.$transaction);

  try {
    const result = await userRewardCycleService.getAdminActiveRewardUsers({
      page: 1,
      pageSize: 20,
      search: "player",
      minPoints: 0,
      maxPoints: 5000,
      sortBy: "points",
      sortDirection: "desc"
    });

    assert.equal(rewardTierCalls, 2);
    assert.equal(transaction.mock.callCount(), 1);
    assert.deepEqual(capturedWhere, {
      status: "active",
      accumulatedUp: {
        gt: 0,
        gte: 0,
        lte: 5000
      },
      user: {
        OR: [
          { name: { contains: "player", mode: "insensitive" } },
          { email: { contains: "player", mode: "insensitive" } },
          {
            gameAccounts: {
              some: { gameLogin: { contains: "player", mode: "insensitive" } }
            }
          }
        ]
      }
    });
    assert.equal(result.pagination.totalItems, 0);
    assert.equal(result.summary.activeUsers, 0);
  } finally {
    mock.restoreAll();
  }
});
