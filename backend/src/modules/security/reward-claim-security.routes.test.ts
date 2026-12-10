import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { authService } from "../auth/auth.service.js";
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
