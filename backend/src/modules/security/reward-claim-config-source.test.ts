import assert from "node:assert/strict";
import test from "node:test";

import { prisma } from "../../database/prisma.js";
import { battlePassService } from "../battle-pass/battle-pass.service.js";
import { dailyLoginService } from "../daily-login/daily-login.service.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { userRewardCycleService } from "../rewards/reward-cycle.service.js";
import { resolveRewardScaleOptionForClaim } from "../rewards/reward-scale.logic.js";

function replaceMethod(target: Record<string, unknown>, name: string, replacement: unknown) {
  const original = target[name];
  target[name] = replacement;
  return () => {
    target[name] = original;
  };
}

test("Login Diario entrega item e quantidade lidos da recompensa configurada", async () => {
  const configured = { id: "reward-daily", rewardType: "ITEM", itemId: 40156, quantity: 7 };
  let deliveryInput: Record<string, unknown> | undefined;
  const cycle = { id: "cycle-daily", currentDay: 5, lastVisitDate: new Date() };
  const tx = {
    $queryRaw: async () => [],
    dailyLoginCycle: { findUniqueOrThrow: async () => cycle },
    user: { findUnique: async () => ({ status: "active", emailVerifiedAt: new Date(), discordUserId: "discord" }) },
    dailyLoginClaim: {
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "claim-daily", ...data }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({
        id: "claim-daily",
        day: 5,
        claimedAt: new Date(),
        ...data
      })
    },
    dailyLoginReward: { findUnique: async () => configured },
    rewardDelivery: { create: async () => ({ id: "delivery-daily" }), update: async () => ({}) },
    paymentAuditLog: { create: async () => ({}) }
  };
  const restores = [
    replaceMethod(prisma as unknown as Record<string, unknown>, "$transaction", async (fn: (value: unknown) => unknown) => fn(tx)),
    replaceMethod(dailyLoginService as unknown as Record<string, unknown>, "resolveActiveSeasonTx", async () => ({ id: "season-daily" })),
    replaceMethod(dailyLoginService as unknown as Record<string, unknown>, "getOrCreateCycleTx", async () => cycle),
    replaceMethod(dailyLoginService as unknown as Record<string, unknown>, "getStatus", async () => ({})),
    replaceMethod(gameDeliveryService as unknown as Record<string, unknown>, "findLinkedGfAccountNameTx", async () => "player"),
    replaceMethod(gameDeliveryService as unknown as Record<string, unknown>, "createDailyLoginItemDeliveryTx", async (_tx: unknown, input: Record<string, unknown>) => {
      deliveryInput = input;
      return { id: "game-daily", status: "delivered" };
    })
  ];

  try {
    await dailyLoginService.claimReward({
      userId: "user-a",
      day: 5,
      idempotencyKey: "daily-config",
      requestInfo: { ip: "127.0.0.1" }
    });
    assert.equal(deliveryInput?.itemId, configured.itemId);
    assert.equal(deliveryInput?.itemQuantity, configured.quantity);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

async function claimBattlePassTrack(track: "FREE" | "PREMIUM") {
  const configured = { id: `reward-${track}`, rewardType: "ITEM", itemId: track === "FREE" ? 41001 : 42001, quantity: track === "FREE" ? 2 : 4 };
  let deliveryInput: Record<string, unknown> | undefined;
  const progress = { id: "progress-a", currentLevel: 10 };
  const tx = {
    $queryRaw: async () => [],
    battlePassSeason: { upsert: async () => ({ id: "season-bp", year: 2026, month: 8, startsAt: new Date(), endsAt: new Date() }) },
    battlePassProgress: { findUnique: async () => progress, findUniqueOrThrow: async () => progress },
    user: { findUnique: async () => ({ status: "active", discordUserId: "discord" }) },
    battlePassClaim: {
      findUnique: async () => null,
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: `claim-${track}`, ...data }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({ id: `claim-${track}`, level: 10, track, claimedAt: new Date(), ...data })
    },
    battlePassEntitlement: { findUnique: async () => ({ status: "ACTIVE" }) },
    battlePassReward: { findUnique: async () => configured },
    rewardDelivery: { create: async () => ({ id: `delivery-${track}` }), update: async () => ({}) },
    paymentAuditLog: { create: async () => ({}) }
  };
  const restores = [
    replaceMethod(prisma as unknown as Record<string, unknown>, "$transaction", async (fn: (value: unknown) => unknown) => fn(tx)),
    replaceMethod(battlePassService as unknown as Record<string, unknown>, "getStatus", async () => ({})),
    replaceMethod(gameDeliveryService as unknown as Record<string, unknown>, "findLinkedGfAccountNameTx", async () => "player"),
    replaceMethod(gameDeliveryService as unknown as Record<string, unknown>, "createBattlePassItemDeliveryTx", async (_tx: unknown, input: Record<string, unknown>) => {
      deliveryInput = input;
      return { id: `game-${track}`, status: "delivered" };
    })
  ];

  try {
    await battlePassService.claimReward({
      userId: "user-a",
      level: 10,
      track,
      idempotencyKey: `bp-${track}`,
      requestInfo: { ip: "127.0.0.1" }
    });
    return { configured, deliveryInput };
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
}

test("Passe gratuito e Premium entregam item e quantidade do catalogo armazenado", async () => {
  for (const track of ["FREE", "PREMIUM"] as const) {
    const { configured, deliveryInput } = await claimBattlePassTrack(track);
    assert.equal(deliveryInput?.itemId, configured.itemId);
    assert.equal(deliveryInput?.itemQuantity, configured.quantity);
  }
});

test("Passe valida o progresso real bloqueado antes de consultar ou entregar o nivel manipulado", async () => {
  let rewardQueries = 0;
  let deliveries = 0;
  const progress = { id: "progress-low", currentLevel: 2 };
  const tx = {
    $queryRaw: async () => [],
    battlePassSeason: { upsert: async () => ({ id: "season-bp", year: 2026, month: 8, startsAt: new Date(), endsAt: new Date() }) },
    battlePassProgress: { findUnique: async () => progress, findUniqueOrThrow: async () => progress },
    user: { findUnique: async () => ({ status: "active", discordUserId: "discord" }) },
    battlePassReward: { findUnique: async () => { rewardQueries += 1; return null; } }
  };
  const restores = [
    replaceMethod(prisma as unknown as Record<string, unknown>, "$transaction", async (fn: (value: unknown) => unknown) => fn(tx)),
    replaceMethod(gameDeliveryService as unknown as Record<string, unknown>, "createBattlePassItemDeliveryTx", async () => { deliveries += 1; return {}; })
  ];

  try {
    await assert.rejects(
      battlePassService.claimReward({
        userId: "user-a",
        level: 10,
        track: "FREE",
        idempotencyKey: "bp-locked",
        requestInfo: { ip: "127.0.0.1" }
      }),
      (error: unknown) => Boolean(error && typeof error === "object" && "code" in error && error.code === "BATTLE_PASS_REWARD_LOCKED")
    );
    assert.equal(rewardQueries, 0);
    assert.equal(deliveries, 0);
  } finally {
    restores.reverse().forEach((restore) => restore());
  }
});

test("Escala resolve a opcao no catalogo do rank e entrega somente o boxItemId configurado", async () => {
  const configuredOptions = [
    { id: "option-a", optionKey: "A", label: "Opcao A", isActive: true, boxItemId: 60045 },
    { id: "option-b", optionKey: "B", label: "Opcao B", isActive: true, boxItemId: 60117 }
  ];
  const resolved = resolveRewardScaleOptionForClaim(configuredOptions, { optionKey: "B" });
  assert.equal(resolved.ok, true);
  if (!resolved.ok) return;

  const stop = new Error("delivery captured");
  let deliveryInput: Record<string, unknown> | undefined;
  const tx = {
    userRewardTierClaim: {
      create: async ({ data }: { data: Record<string, unknown> }) => ({ id: "claim-scale", ...data }),
      update: async ({ data }: { data: Record<string, unknown> }) => ({ id: "claim-scale", ...data })
    },
    rewardDelivery: { create: async () => ({ id: "delivery-scale" }) }
  };
  const restoreDelivery = replaceMethod(
    gameDeliveryService as unknown as Record<string, unknown>,
    "createRewardBoxDeliveryTx",
    async (_tx: unknown, input: Record<string, unknown>) => {
      deliveryInput = input;
      throw stop;
    }
  );

  try {
    const createClaim = (userRewardCycleService as unknown as {
      createTierClaimWithDeliveryTx: (txValue: unknown, input: Record<string, unknown>) => Promise<unknown>;
    }).createTierClaimWithDeliveryTx.bind(userRewardCycleService);
    await assert.rejects(createClaim(tx, {
      userId: "user-a",
      cycle: { id: "cycle-scale", cycleNumber: 1, accumulatedUp: 3000, status: "active" },
      tier: { id: "tier-1", code: "rank_1" },
      option: resolved.option,
      idempotencyKey: "scale-config",
      requestInfo: { ip: "127.0.0.1" },
      now: new Date()
    }), stop);
    assert.equal(deliveryInput?.itemId, resolved.option.boxItemId);
    assert.equal(deliveryInput?.itemId, 60117);
  } finally {
    restoreDelivery();
  }
});

for (const [code, boxItemId] of [["rank_6", 60122], ["rank_7", 62572]] as const) {
  test(`${code} enfileira apenas a caixa ${boxItemId} x1`, async () => {
    const stop = new Error("delivery captured");
    let deliveryInput: Record<string, unknown> | undefined;
    let rewardAmount: number | undefined;
    const tx = {
      userRewardTierClaim: {
        create: async () => ({ id: `claim-${code}` }),
        update: async () => ({ id: `claim-${code}` })
      },
      rewardDelivery: {
        create: async ({ data }: { data: { rewardAmount: number } }) => {
          rewardAmount = data.rewardAmount;
          return { id: `delivery-${code}` };
        }
      }
    };
    const restoreDelivery = replaceMethod(
      gameDeliveryService as unknown as Record<string, unknown>,
      "createRewardBoxDeliveryTx",
      async (_tx: unknown, input: Record<string, unknown>) => {
        deliveryInput = input;
        throw stop;
      }
    );
    try {
      const createClaim = (userRewardCycleService as unknown as {
        createTierClaimWithDeliveryTx: (txValue: unknown, input: Record<string, unknown>) => Promise<unknown>;
      }).createTierClaimWithDeliveryTx.bind(userRewardCycleService);
      await assert.rejects(createClaim(tx, {
        userId: "user-a",
        cycle: { id: "cycle-scale", cycleNumber: 1, accumulatedUp: 40000, status: "active" },
        tier: { id: `tier-${code}`, code },
        option: { id: `option-${code}`, optionKey: "A", label: "Opcao A", boxItemId },
        idempotencyKey: `claim-${code}`,
        now: new Date()
      }), stop);
      assert.equal(deliveryInput?.itemId, boxItemId);
      assert.equal(rewardAmount, 1);
    } finally {
      restoreDelivery();
    }
  });
}
