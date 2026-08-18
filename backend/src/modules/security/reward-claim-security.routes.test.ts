import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { authService } from "../auth/auth.service.js";
import { battlePassService } from "../battle-pass/battle-pass.service.js";
import { dailyLoginService } from "../daily-login/daily-login.service.js";
import { userRewardCycleService } from "../rewards/reward-cycle.service.js";
import { csrfService } from "./csrf.service.js";
import { sessionsService } from "../sessions/sessions.service.js";

const SESSION_USER_ID = "00000000-0000-4000-8000-0000000000a1";
const OTHER_USER_ID = "00000000-0000-4000-8000-0000000000b2";

function mockAuthenticatedRequest() {
  mock.method(sessionsService, "findValidSession", async () => ({ csrfTokenHash: "hash" }) as never);
  mock.method(csrfService, "verifyToken", () => true);
  mock.method(authService, "getCurrentUser", async () => ({ id: SESSION_USER_ID }) as never);
  mock.method(authService, "requireVerifiedUser", async () => undefined);
}

const authenticatedHeaders = {
  "content-type": "application/json",
  cookie: `${env.SESSION_COOKIE_NAME}=session-a`,
  origin: "http://localhost:5173",
  "x-csrf-token": "csrf",
  "idempotency-key": "security-test-key"
};

test("Login Diario aceita somente o dia da URL e rejeita item/quantidade do cliente", async () => {
  mockAuthenticatedRequest();
  const claim = mock.method(dailyLoginService, "claimReward", async (input: { userId: string; day: number }) => ({
    claim: { id: "claim-daily", day: input.day, claimedAt: new Date().toISOString() },
    status: {}
  }) as never);
  const app = await buildApp();

  try {
    const valid = await app.inject({
      method: "POST",
      url: "/api/daily-login/claims/5",
      headers: authenticatedHeaders,
      payload: {}
    });
    assert.equal(valid.statusCode, 201);
    assert.equal(claim.mock.calls[0]?.arguments[0].userId, SESSION_USER_ID);
    assert.equal(claim.mock.calls[0]?.arguments[0].day, 5);

    const manipulated = await app.inject({
      method: "POST",
      url: "/api/daily-login/claims/5",
      headers: { ...authenticatedHeaders, "idempotency-key": "security-test-key-2" },
      payload: { itemId: 999999, quantity: 999999, userId: OTHER_USER_ID }
    });
    assert.equal(manipulated.statusCode, 400);
    assert.equal(claim.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("Passe gratuito e Premium aceitam somente nivel/trilha e rejeitam referencias de outro usuario", async () => {
  mockAuthenticatedRequest();
  const claim = mock.method(battlePassService, "claimReward", async (input: { userId: string; level: number; track: string }) => ({
    claim: { id: "claim-bp", level: input.level, track: input.track, claimedAt: new Date().toISOString() },
    status: {}
  }) as never);
  const app = await buildApp();

  try {
    for (const track of ["FREE", "PREMIUM"] as const) {
      const response = await app.inject({
        method: "POST",
        url: "/api/battle-pass/claims",
        headers: { ...authenticatedHeaders, "idempotency-key": `battle-pass-${track}` },
        payload: { level: 10, track }
      });
      assert.equal(response.statusCode, 201);
    }
    assert.equal(claim.mock.calls[0]?.arguments[0].userId, SESSION_USER_ID);
    assert.equal(claim.mock.calls[1]?.arguments[0].userId, SESSION_USER_ID);

    const manipulated = await app.inject({
      method: "POST",
      url: "/api/battle-pass/claims",
      headers: { ...authenticatedHeaders, "idempotency-key": "bp-idor" },
      payload: {
        level: 10,
        track: "PREMIUM",
        itemId: 999999,
        quantity: 999999,
        userId: OTHER_USER_ID,
        claimId: "00000000-0000-4000-8000-0000000000c3",
        battlePassProgressId: "00000000-0000-4000-8000-0000000000d4"
      }
    });
    assert.equal(manipulated.statusCode, 400);
    assert.equal(claim.mock.callCount(), 2);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("Escala aceita somente a escolha configurada e rejeita valor de recompensa enviado pelo cliente", async () => {
  const previousEnabled = env.REWARD_SCALE_ENABLED;
  env.REWARD_SCALE_ENABLED = true;
  mockAuthenticatedRequest();
  const claim = mock.method(userRewardCycleService, "claimTier", async (input: { userId: string; tierCode: string }) => ({
    statusCode: 201,
    body: { tierCode: input.tierCode, selectedBoxItemId: 60045 }
  }) as never);
  const app = await buildApp();

  try {
    const valid = await app.inject({
      method: "POST",
      url: "/api/rewards/tiers/rank_1/claim",
      headers: authenticatedHeaders,
      payload: { optionKey: "A" }
    });
    assert.equal(valid.statusCode, 201);
    assert.equal(valid.json().selectedBoxItemId, 60045);
    assert.equal(claim.mock.calls[0]?.arguments[0].userId, SESSION_USER_ID);

    const manipulated = await app.inject({
      method: "POST",
      url: "/api/rewards/tiers/rank_1/claim",
      headers: { ...authenticatedHeaders, "idempotency-key": "scale-extra" },
      payload: { optionKey: "A", itemId: 999999, boxItemId: 999999, quantity: 999999 }
    });
    assert.equal(manipulated.statusCode, 400);
    assert.equal(claim.mock.callCount(), 1);
  } finally {
    env.REWARD_SCALE_ENABLED = previousEnabled;
    await app.close();
    mock.restoreAll();
  }
});

test("status e entitlement do Passe sempre usam a sessao e rejeitam userId no body", async () => {
  mockAuthenticatedRequest();
  const getStatus = mock.method(battlePassService, "getStatus", async (userId: string) => ({ owner: userId }) as never);
  const app = await buildApp();

  try {
    const status = await app.inject({
      method: "POST",
      url: `/api/battle-pass/status?userId=${OTHER_USER_ID}`,
      headers: authenticatedHeaders,
      payload: {}
    });
    assert.equal(status.statusCode, 200);
    assert.equal(status.json().owner, SESSION_USER_ID);
    assert.deepEqual(getStatus.mock.calls[0]?.arguments, [SESSION_USER_ID]);

    const manipulated = await app.inject({
      method: "POST",
      url: "/api/battle-pass/status",
      headers: authenticatedHeaders,
      payload: { userId: OTHER_USER_ID }
    });
    assert.equal(manipulated.statusCode, 400);
    assert.equal(getStatus.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
  }
});

test("compra Premium usa o usuario da sessao e rejeita userId/entitlementId manipulados", async () => {
  const previousPremiumEnabled = env.BATTLE_PASS_PREMIUM_ENABLED;
  env.BATTLE_PASS_PREMIUM_ENABLED = true;
  mockAuthenticatedRequest();
  const createOrder = mock.method(battlePassService, "createPremiumOrder", async (input: { userId: string }) => ({
    statusCode: 201,
    body: { owner: input.userId }
  }) as never);
  const app = await buildApp();

  try {
    const valid = await app.inject({
      method: "POST",
      url: `/api/battle-pass/premium/order?userId=${OTHER_USER_ID}`,
      headers: authenticatedHeaders,
      payload: {}
    });
    assert.equal(valid.statusCode, 201);
    assert.equal(valid.json().owner, SESSION_USER_ID);

    const manipulated = await app.inject({
      method: "POST",
      url: "/api/battle-pass/premium/order",
      headers: { ...authenticatedHeaders, "idempotency-key": "premium-idor" },
      payload: { userId: OTHER_USER_ID, entitlementId: "00000000-0000-4000-8000-0000000000e5" }
    });
    assert.equal(manipulated.statusCode, 400);
    assert.equal(createOrder.mock.callCount(), 1);
  } finally {
    env.BATTLE_PASS_PREMIUM_ENABLED = previousPremiumEnabled;
    await app.close();
    mock.restoreAll();
  }
});
