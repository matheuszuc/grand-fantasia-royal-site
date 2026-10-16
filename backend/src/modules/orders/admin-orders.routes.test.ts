import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { adminApiKeyService } from "../admin/admin-api-key.service.js";
import { ordersService } from "./orders.service.js";

const ordersReadApiKey = {
  id: "00000000-0000-0000-0000-000000000201",
  userId: "00000000-0000-0000-0000-000000000202",
  scopes: ["orders_read"],
  user: {
    id: "00000000-0000-0000-0000-000000000202",
    role: "ADMIN",
    status: "active"
  }
};

function authMocks() {
  const findActiveBySecret = mock.method(
    adminApiKeyService,
    "findActiveBySecret",
    async () => ordersReadApiKey
  );
  const touchLastUsed = mock.method(adminApiKeyService, "touchLastUsed", async () => ordersReadApiKey);
  return { findActiveBySecret, touchLastUsed };
}

test("rota purchase-totals exige API key", async () => {
  const app = await buildApp();

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/orders/purchase-totals"
    });

    assert.equal(response.statusCode, 401);
    assert.doesNotMatch(response.body, /Route GET:\/admin\/orders\/purchase-totals not found/);
  } finally {
    await app.close();
  }
});

test("retorna os totais de Royal Coin por usuario vindos do service", async () => {
  const app = await buildApp();
  authMocks();
  const getRoyalCoinPurchaseTotals = mock.method(ordersService, "getRoyalCoinPurchaseTotals", async () => [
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

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/orders/purchase-totals",
      headers: { "x-admin-api-key": "suk_test" }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(getRoyalCoinPurchaseTotals.mock.callCount(), 1);
    assert.deepEqual(response.json().users, [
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
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("usuario sem pedidos confirmados nao aparece na lista", async () => {
  const app = await buildApp();
  authMocks();
  const getRoyalCoinPurchaseTotals = mock.method(
    ordersService,
    "getRoyalCoinPurchaseTotals",
    async () => []
  );

  try {
    const response = await app.inject({
      method: "GET",
      url: "/admin/orders/purchase-totals",
      headers: { "x-admin-api-key": "suk_test" }
    });

    assert.equal(response.statusCode, 200);
    assert.equal(getRoyalCoinPurchaseTotals.mock.callCount(), 1);
    assert.deepEqual(response.json().users, []);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});
