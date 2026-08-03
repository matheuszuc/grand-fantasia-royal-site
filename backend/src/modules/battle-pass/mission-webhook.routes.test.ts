import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { buildApp } from "../../app.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { battlePassService } from "./battle-pass.service.js";

const TEST_SECRET = "test-secret-1234567890abcdef";
const AUTHORIZED = { authorization: `Bearer ${TEST_SECRET}`, "content-type": "application/json" };

function withMissionWebhookEnv() {
  const original = {
    secret: env.BATTLE_PASS_WEBHOOK_SECRET,
    eligible: env.BATTLE_PASS_ELIGIBLE_QUEST_IDS,
    cron: env.BATTLE_PASS_ARENA_CRON_EXPRESSION
  };
  (env as { BATTLE_PASS_WEBHOOK_SECRET?: string }).BATTLE_PASS_WEBHOOK_SECRET = TEST_SECRET;
  (env as { BATTLE_PASS_ELIGIBLE_QUEST_IDS: string }).BATTLE_PASS_ELIGIBLE_QUEST_IDS = "8010,8011,8012,8013,8014";
  (env as { BATTLE_PASS_ARENA_CRON_EXPRESSION: string }).BATTLE_PASS_ARENA_CRON_EXPRESSION = "";
  return () => {
    (env as { BATTLE_PASS_WEBHOOK_SECRET?: string }).BATTLE_PASS_WEBHOOK_SECRET = original.secret;
    (env as { BATTLE_PASS_ELIGIBLE_QUEST_IDS: string }).BATTLE_PASS_ELIGIBLE_QUEST_IDS = original.eligible;
    (env as { BATTLE_PASS_ARENA_CRON_EXPRESSION: string }).BATTLE_PASS_ARENA_CRON_EXPRESSION = original.cron;
  };
}

// Prisma Client v6 model delegates (prisma.gameAccount, etc.) are lazily-bound
// Proxies, not plain data properties â€” node:test's mock.method() reads
// Object.getOwnPropertyDescriptor() and fails with "methodName must be a
// method. Received undefined" against them (confirmed: descriptor.value is
// always undefined even though `typeof prisma.gameAccount.findFirst` is
// "function"). Direct property assignment works instead (the descriptor is
// configurable/writable), so we stub-and-restore manually here.
function stubPrismaMethod<T extends object, K extends keyof T>(target: T, method: K, impl: T[K]) {
  const original = target[method];
  target[method] = impl;
  return () => {
    target[method] = original;
  };
}

const VALID_PAYLOAD = {
  event: "mission_completed",
  missionId: 8011,
  playerId: 200000008,
  characterName: "Maybank",
  accountName: "maybank_login",
  level: 52,
  familyId: 1,
  serverTimestamp: "2026/07/31 22:14:05",
  receivedAt: "2026-07-31T22:14:07.123Z"
};

test("mission webhook: 401 sem header Authorization", async () => {
  const restore = withMissionWebhookEnv();
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: { "content-type": "application/json" },
      payload: VALID_PAYLOAD
    });
    assert.equal(response.statusCode, 401);
  } finally {
    await app.close();
    restore();
  }
});

test("mission webhook: 401 com Bearer errado", async () => {
  const restore = withMissionWebhookEnv();
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: { authorization: "Bearer wrong-token-1234567890abcdef", "content-type": "application/json" },
      payload: VALID_PAYLOAD
    });
    assert.equal(response.statusCode, 401);
  } finally {
    await app.close();
    restore();
  }
});

test("mission webhook: 503 quando o secret nao esta configurado", async () => {
  const restore = withMissionWebhookEnv();
  (env as { BATTLE_PASS_WEBHOOK_SECRET?: string }).BATTLE_PASS_WEBHOOK_SECRET = undefined;
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: { authorization: `Bearer ${TEST_SECRET}`, "content-type": "application/json" },
      payload: VALID_PAYLOAD
    });
    assert.equal(response.statusCode, 503);
  } finally {
    await app.close();
    restore();
  }
});

test("mission webhook: 400 com payload malformado", async () => {
  const restore = withMissionWebhookEnv();
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: { event: "mission_completed", missionId: "not-a-number", accountName: "x" }
    });
    assert.equal(response.statusCode, 400);
  } finally {
    await app.close();
    restore();
  }
});

test("mission webhook: 200 no-op para missionId nao mapeado", async () => {
  const restore = withMissionWebhookEnv();
  let findFirstCalls = 0;
  const restoreFindFirst = stubPrismaMethod(prisma.gameAccount, "findFirst", (async () => {
    findFirstCalls += 1;
    return null;
  }) as typeof prisma.gameAccount.findFirst);
  const grant = mock.method(battlePassService, "grantQuestXpForCompletion", async () => ({ grantedXp: 25, duplicate: false }) as never);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: { ...VALID_PAYLOAD, missionId: 99999 }
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.applied, false);
    assert.equal(body.reason, "unmapped_mission");
    assert.equal(findFirstCalls, 0);
    assert.equal(grant.mock.callCount(), 0);
  } finally {
    await app.close();
    mock.restoreAll();
    restoreFindFirst();
    restore();
  }
});

test("mission webhook: 200 no-op para accountName sem conta linkada", async () => {
  const restore = withMissionWebhookEnv();
  const restoreFindFirst = stubPrismaMethod(prisma.gameAccount, "findFirst", (async () => null) as typeof prisma.gameAccount.findFirst);
  const grant = mock.method(battlePassService, "grantQuestXpForCompletion", async () => ({ grantedXp: 25, duplicate: false }) as never);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: VALID_PAYLOAD
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.applied, false);
    assert.equal(body.reason, "unlinked_account");
    assert.equal(grant.mock.callCount(), 0);
  } finally {
    await app.close();
    mock.restoreAll();
    restoreFindFirst();
    restore();
  }
});

test("mission webhook: caminho feliz aplica progresso", async () => {
  const restore = withMissionWebhookEnv();
  const restoreFindFirst = stubPrismaMethod(
    prisma.gameAccount,
    "findFirst",
    (async () => ({ userId: "00000000-0000-0000-0000-000000000042" })) as typeof prisma.gameAccount.findFirst
  );
  const grant = mock.method(battlePassService, "grantQuestXpForCompletion", async (userId: string, ref: string) => {
    assert.equal(userId, "00000000-0000-0000-0000-000000000042");
    assert.equal(ref, "mission:8011:maybank_login");
    return { grantedXp: 25, duplicate: false } as never;
  });
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: VALID_PAYLOAD
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.applied, true);
    assert.equal(body.grantedXp, 25);
    assert.equal(grant.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
    restoreFindFirst();
    restore();
  }
});

test("mission webhook: evento duplicado retorna no-op sem duplicar", async () => {
  const restore = withMissionWebhookEnv();
  const restoreFindFirst = stubPrismaMethod(
    prisma.gameAccount,
    "findFirst",
    (async () => ({ userId: "00000000-0000-0000-0000-000000000042" })) as typeof prisma.gameAccount.findFirst
  );
  mock.method(battlePassService, "grantQuestXpForCompletion", async () => ({ grantedXp: 0, duplicate: true, status: {} }) as never);
  const app = await buildApp();
  try {
    const response = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: VALID_PAYLOAD
    });
    assert.equal(response.statusCode, 200);
    const body = response.json();
    assert.equal(body.applied, false);
    assert.equal(body.reason, "duplicate");
  } finally {
    await app.close();
    mock.restoreAll();
    restoreFindFirst();
    restore();
  }
});

