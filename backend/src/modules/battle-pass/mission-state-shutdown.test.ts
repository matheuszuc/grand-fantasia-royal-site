import assert from "node:assert/strict";
import test, { mock } from "node:test";

import { prisma } from "../../database/prisma.js";
import { beginScheduledOperationShutdown, isScheduledOperationShutdownRequested } from "../../utils/server-shutdown.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { missionStateService } from "./mission-state.service.js";

// Arquivo isolado: beginScheduledOperationShutdown() altera estado global do modulo
// e nao tem volta; cada arquivo de teste roda em processo proprio.

function stubPrismaMethod<T extends object, K extends keyof T>(target: T, method: K, impl: T[K]) {
  const original = target[method];
  target[method] = impl;
  return () => { target[method] = original; };
}

test("mission_state para entre personagens quando o shutdown comeca", async () => {
  const restores = [
    stubPrismaMethod(prisma.gameAccount, "findMany", (async () => [
      { userId: "00000000-0000-0000-0000-000000000001", gameLogin: "playerA" }
    ]) as never),
    stubPrismaMethod(prisma.missionStateBaseline, "findUnique", (async () => null) as never),
    stubPrismaMethod(prisma.missionStateBaseline, "create", (async () => ({})) as never)
  ];
  mock.method(gfDatabaseService, "isConfigured", () => true);
  mock.method(gfDatabaseService, "getCharacterIdsByAccountLogins", async () => [
    { id: 1, account_name: "playerA" },
    { id: 2, account_name: "playerA" },
    { id: 3, account_name: "playerA" }
  ]);
  let probes = 0;
  mock.method(gfDatabaseService, "getMissionState", async () => {
    probes += 1;
    // SIGTERM chega durante o primeiro personagem.
    if (!isScheduledOperationShutdownRequested()) beginScheduledOperationShutdown();
    return [];
  });

  try {
    const summary = await missionStateService.runCheck();
    assert.equal(summary.interruptedByShutdown, true);
    assert.equal(summary.charactersChecked, 1);
    // O personagem em andamento termina todas as suas missoes (unidade idempotente).
    assert.equal(probes, summary.missionsProbed);
    assert.ok(probes > 0);
  } finally {
    restores.forEach((restore) => restore());
    mock.restoreAll();
  }
});
