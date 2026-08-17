import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { DAILY_LOGIN_TOTAL_DAYS } from "./daily-login.logic.js";
import { dailyLoginService } from "./daily-login.service.js";

function replaceMethod(target: Record<string, unknown>, name: string, replacement: unknown) {
  const original = target[name];
  target[name] = replacement;
  return () => {
    target[name] = original;
  };
}

test("resgate do ultimo dia conclui somente o ciclo do usuario e inicia o proximo no Dia 1", async () => {
  const userId = "00000000-0000-4000-8000-000000000001";
  const seasonId = "00000000-0000-4000-8000-000000000002";
  const cycle = {
    id: "00000000-0000-4000-8000-000000000003",
    userId,
    seasonId,
    cycleNumber: 4,
    currentDay: DAILY_LOGIN_TOTAL_DAYS,
    lastVisitDate: new Date("2026-08-17T00:00:00.000Z"),
    completedAt: null
  };
  const updates: Array<{ id: string; data: Record<string, unknown> }> = [];
  const creates: Array<Record<string, unknown>> = [];

  const tx = {
    $queryRaw: async () => [],
    user: {
      findUnique: async () => ({
        status: "active",
        emailVerifiedAt: new Date(),
        discordUserId: "123456789012345678"
      })
    },
    dailyLoginCycle: {
      findUniqueOrThrow: async () => cycle,
      update: async ({ where, data }: { where: { id: string }; data: Record<string, unknown> }) => {
        updates.push({ id: where.id, data });
        return { ...cycle, ...data };
      },
      create: async ({ data }: { data: Record<string, unknown> }) => {
        creates.push(data);
        return {
          id: "00000000-0000-4000-8000-000000000004",
          ...data
        };
      }
    },
    dailyLoginClaim: {
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "00000000-0000-4000-8000-000000000005",
        ...data
      }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "00000000-0000-4000-8000-000000000005",
        userId,
        cycleId: cycle.id,
        rewardId: "00000000-0000-4000-8000-000000000006",
        day: DAILY_LOGIN_TOTAL_DAYS,
        claimedAt: new Date("2026-08-17T12:00:00.000Z"),
        ...data
      })
    },
    dailyLoginReward: {
      findUnique: async () => ({
        id: "00000000-0000-4000-8000-000000000006",
        rewardType: "ITEM",
        itemId: 40156,
        quantity: 3
      })
    },
    rewardDelivery: {
      create: async () => ({ id: "00000000-0000-4000-8000-000000000007" }),
      update: async () => ({})
    },
    paymentAuditLog: {
      create: async () => ({})
    }
  };

  const restores = [
    replaceMethod(prisma as unknown as Record<string, unknown>, "$transaction", async (fn: (value: unknown) => unknown) => fn(tx)),
    replaceMethod(dailyLoginService as unknown as Record<string, unknown>, "resolveActiveSeasonTx", async () => ({
      id: seasonId,
      year: 2026,
      month: 8,
      startsAt: new Date("2026-08-01T03:00:00.000Z"),
      endsAt: new Date("2026-09-01T03:00:00.000Z")
    })),
    replaceMethod(dailyLoginService as unknown as Record<string, unknown>, "getOrCreateCycleTx", async () => cycle),
    replaceMethod(dailyLoginService as unknown as Record<string, unknown>, "getStatus", async () => ({
      progress: { currentDay: 1 }
    })),
    replaceMethod(gameDeliveryService as unknown as Record<string, unknown>, "findLinkedGfAccountNameTx", async () => "player"),
    replaceMethod(gameDeliveryService as unknown as Record<string, unknown>, "createDailyLoginItemDeliveryTx", async () => ({
      id: "00000000-0000-4000-8000-000000000008",
      status: "pending"
    })),
    replaceMethod(gameDeliveryService as unknown as Record<string, unknown>, "processDeliveryById", async () => undefined)
  ];

  try {
    const result = await dailyLoginService.claimReward({
      userId,
      day: DAILY_LOGIN_TOTAL_DAYS,
      idempotencyKey: "daily-final-claim",
      requestInfo: { ip: "127.0.0.1" }
    });

    assert.equal(result.cycleRestarted, true);
    assert.equal(result.status.progress.currentDay, 1);
    assert.equal(updates.length, 1);
    assert.equal(updates[0]?.id, cycle.id);
    assert.ok(updates[0]?.data.completedAt instanceof Date);
    assert.equal(creates.length, 1);
    assert.equal(creates[0]?.userId, userId);
    assert.equal(creates[0]?.seasonId, seasonId);
    assert.equal(creates[0]?.cycleNumber, 5);
    assert.equal(creates[0]?.currentDay, 1);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});
