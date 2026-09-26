import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { authService } from "../auth/auth.service.js";
import { manualPurchaseBodySchema } from "./manual-reward-purchase.routes.js";

test("operador so entra nas novas rotas; USER recebe 403; ADMIN tambem entra", async () => {
  const app = await buildApp();
  let role = "USER";
  let status = "active";
  const current = mock.method(authService, "getCurrentUser", async () => ({
    id: "00000000-0000-4000-8000-000000000001", role, status, emailVerified: true
  }) as never);
  try {
    const request = (url: string) => app.inject({ method: "GET", url, headers: { origin: "http://localhost:5173" } });
    assert.equal((await request("/admin/manual-reward-purchase/me")).statusCode, 403);
    assert.equal((await app.inject({
      method: "POST", url: "/admin/manual-reward-purchase",
      headers: { origin: "http://localhost:5173", "content-type": "application/json" },
      payload: { userId: "00000000-0000-4000-8000-000000000001", amount: 40_000,
        externalReference: "PAYPAL-XYZ123", confirmationText: "player123" }
    })).statusCode, 403);
    role = "REWARD_OPERATOR";
    assert.equal((await request("/admin/manual-reward-purchase/me")).statusCode, 200);
    status = "suspended";
    assert.equal((await request("/admin/manual-reward-purchase/me")).statusCode, 403);
    status = "active";
    assert.equal((await request("/admin/me")).statusCode, 403);
    assert.equal((await request("/admin/rewards/active-users")).statusCode, 401);
    role = "ADMIN";
    assert.equal((await request("/admin/manual-reward-purchase/me")).statusCode, 200);
  } finally {
    current.mock.restore();
    await app.close();
  }
});

test("schema da compra rejeita zero, negativos e valores alem do limite", () => {
  const body = {
    userId: "00000000-0000-4000-8000-000000000001",
    amount: 40_000,
    externalReference: "PAYPAL-XYZ123",
    confirmationText: "player123"
  };
  assert.equal(manualPurchaseBodySchema.safeParse(body).success, true);
  for (const amount of [0, -1, 1.5, 1_000_001]) {
    assert.equal(manualPurchaseBodySchema.safeParse({ ...body, amount }).success, false);
  }
  assert.equal(manualPurchaseBodySchema.safeParse({ ...body, externalReference: "   " }).success, false);
  assert.equal(manualPurchaseBodySchema.safeParse({ ...body, userId: "player123" }).success, false);
});
