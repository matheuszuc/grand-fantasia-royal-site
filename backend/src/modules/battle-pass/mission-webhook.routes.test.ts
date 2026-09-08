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

// receivedAt agora e validado contra o relogio do servidor (janela
// BATTLE_PASS_MISSION_MAX_SKEW_MINUTES), entao os fixtures precisam ser
// relativos ao "agora" em vez de uma data fixa no passado. serverTimestamp
// continua fixo: e o horario local do jogo, usado so como discriminador de
// dedup, e nunca e comparado ao relogio do backend.
function recentIso(offsetMs = 0) {
  return new Date(Date.now() + offsetMs).toISOString();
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
  receivedAt: recentIso()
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
    assert.equal(ref, "mission:8011:maybank_login:2026/07/31 22:14:05");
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

test("mission webhook: missao repetivel concede XP em entregas distintas (timestamps diferentes)", async () => {
  const restore = withMissionWebhookEnv();
  const restoreFindFirst = stubPrismaMethod(
    prisma.gameAccount,
    "findFirst",
    (async () => ({ userId: "00000000-0000-0000-0000-000000000042" })) as typeof prisma.gameAccount.findFirst
  );
  const seenRefs: string[] = [];
  const grant = mock.method(battlePassService, "grantQuestXpForCompletion", async (_userId: string, ref: string) => {
    seenRefs.push(ref);
    return { grantedXp: 25, duplicate: false } as never;
  });
  const app = await buildApp();
  try {
    const first = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: { ...VALID_PAYLOAD, serverTimestamp: "2026/07/31 22:14:05", receivedAt: recentIso() }
    });
    const second = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: { ...VALID_PAYLOAD, serverTimestamp: "2026/07/31 22:21:54", receivedAt: recentIso(1000) }
    });
    assert.equal(first.statusCode, 200);
    assert.equal(second.statusCode, 200);
    assert.equal(first.json().applied, true);
    assert.equal(second.json().applied, true);
    assert.equal(grant.mock.callCount(), 2);
    assert.notEqual(seenRefs[0], seenRefs[1]);
    assert.equal(seenRefs[0], "mission:8011:maybank_login:2026/07/31 22:14:05");
    assert.equal(seenRefs[1], "mission:8011:maybank_login:2026/07/31 22:21:54");
  } finally {
    await app.close();
    mock.restoreAll();
    restoreFindFirst();
    restore();
  }
});

test("mission webhook: reenvio do MESMO evento (mesmo serverTimestamp) permanece no-op", async () => {
  const restore = withMissionWebhookEnv();
  const restoreFindFirst = stubPrismaMethod(
    prisma.gameAccount,
    "findFirst",
    (async () => ({ userId: "00000000-0000-0000-0000-000000000042" })) as typeof prisma.gameAccount.findFirst
  );
  const seenRefs: string[] = [];
  const grant = mock.method(battlePassService, "grantQuestXpForCompletion", async (_userId: string, ref: string) => {
    seenRefs.push(ref);
    const isRetry = seenRefs.filter((r) => r === ref).length > 1;
    return isRetry
      ? ({ grantedXp: 0, duplicate: true, status: {} } as never)
      : ({ grantedXp: 25, duplicate: false } as never);
  });
  const app = await buildApp();
  try {
    const first = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: VALID_PAYLOAD
    });
    const retry = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: VALID_PAYLOAD
    });
    assert.equal(first.statusCode, 200);
    assert.equal(retry.statusCode, 200);
    assert.equal(first.json().applied, true);
    assert.equal(retry.json().applied, false);
    assert.equal(retry.json().reason, "duplicate");
    assert.equal(grant.mock.callCount(), 2);
    assert.equal(seenRefs[0], seenRefs[1]);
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


// Item 13 da auditoria de 2026-09-08 — o discriminador de dedup vem do proprio
// corpo da requisicao, entao quem tivesse BATTLE_PASS_WEBHOOK_SECRET podia cunhar
// eventos "novos" indefinidamente so variando o timestamp e preencher uma
// temporada inteira de XP de uma vez. Amarrar receivedAt ao relogio do servidor
// obriga o atacante a operar em tempo real, dentro dos limites diarios ja
// existentes.
test("mission webhook: receivedAt antigo e recusado sem conceder XP", async () => {
  const restore = withMissionWebhookEnv();
  const restoreFindFirst = stubPrismaMethod(
    prisma.gameAccount,
    "findFirst",
    (async () => ({ userId: "00000000-0000-0000-0000-000000000042" })) as typeof prisma.gameAccount.findFirst
  );
  const grant = mock.method(
    battlePassService,
    "grantQuestXpForCompletion",
    async () => ({ grantedXp: 30, duplicate: false, status: {} }) as never
  );
  const app = await buildApp();
  try {
    // Backfill: um evento datado de 30 dias atras.
    const stale = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: { ...VALID_PAYLOAD, receivedAt: recentIso(-30 * 24 * 60 * 60 * 1000) }
    });
    assert.equal(stale.statusCode, 200);
    assert.equal(stale.json().applied, false);
    assert.equal(stale.json().reason, "stale_timestamp");

    // Relogio adiantado tambem nao vale.
    const future = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: { ...VALID_PAYLOAD, receivedAt: recentIso(60 * 60 * 1000) }
    });
    assert.equal(future.json().reason, "stale_timestamp");

    // Nenhuma das duas chegou a conceder XP.
    assert.equal(grant.mock.callCount(), 0);

    // O trafego legitimo, em tempo real, continua passando.
    const fresh = await app.inject({
      method: "POST",
      url: "/api/battle-pass/mission-completed",
      headers: AUTHORIZED,
      payload: { ...VALID_PAYLOAD, receivedAt: recentIso() }
    });
    assert.equal(fresh.json().applied, true);
    assert.equal(grant.mock.callCount(), 1);
  } finally {
    await app.close();
    mock.restoreAll();
    restoreFindFirst();
    restore();
  }
});
