import assert from "node:assert/strict";
import test from "node:test";

import { aggregateRoyalCoinPurchaseTotals } from "./orders.service.js";

function makeOrder(overrides: Partial<Record<string, unknown>> = {}) {
  return {
    userId: "user-1",
    packageCode: "royal-coin-100",
    packageName: "100 Royal Coin",
    rewardType: "ROYAL_COIN",
    rewardAmount: 100,
    metadata: {},
    payment: { amountCents: 1000 },
    user: { email: "user1@example.com", gameAccounts: [{ gameLogin: "Login1" }] },
    ...overrides
  } as Parameters<typeof aggregateRoyalCoinPurchaseTotals>[0][number];
}

test("soma corretamente multiplas compras do mesmo usuario e ordena do maior para o menor", () => {
  const result = aggregateRoyalCoinPurchaseTotals([
    makeOrder({ userId: "user-1", rewardAmount: 100, payment: { amountCents: 1000 } }),
    makeOrder({ userId: "user-1", rewardAmount: 50, payment: { amountCents: 500 } }),
    makeOrder({
      userId: "user-2",
      rewardAmount: 500,
      payment: { amountCents: 5000 },
      user: { email: "user2@example.com", gameAccounts: [] }
    })
  ]);

  assert.deepEqual(result, [
    {
      userId: "user-2",
      userEmail: "user2@example.com",
      gameLogin: null,
      totalRoyalCoin: 500,
      totalAmountCentsPaid: 5000
    },
    {
      userId: "user-1",
      userEmail: "user1@example.com",
      gameLogin: "Login1",
      totalRoyalCoin: 150,
      totalAmountCentsPaid: 1500
    }
  ]);
});

test("usuario sem nenhuma compra de Royal Coin nao aparece na lista (lista vazia)", () => {
  const result = aggregateRoyalCoinPurchaseTotals([]);
  assert.deepEqual(result, []);
});

test("pedidos que nao sao de Royal Coin (ex: Battle Pass) nao entram na soma", () => {
  const result = aggregateRoyalCoinPurchaseTotals([
    makeOrder({ userId: "user-3", rewardType: "BATTLE_PASS", packageCode: "battle-pass-1" })
  ]);

  assert.deepEqual(result, []);
});

test("ordena varios usuarios do maior para o menor total de Royal Coin", () => {
  const result = aggregateRoyalCoinPurchaseTotals([
    makeOrder({ userId: "a", rewardAmount: 10 }),
    makeOrder({ userId: "b", rewardAmount: 300 }),
    makeOrder({ userId: "c", rewardAmount: 150 })
  ]);

  assert.deepEqual(
    result.map((r) => r.userId),
    ["b", "c", "a"]
  );
});
