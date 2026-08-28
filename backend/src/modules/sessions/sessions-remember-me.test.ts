import assert from "node:assert/strict";
import test from "node:test";

import { getSessionCookieOptions } from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { sessionsRepository } from "./sessions.repository.js";
import { SessionsService } from "./sessions.service.js";

test("rememberMe controla igualmente a validade da sessao e do cookie", async () => {
  const originalCreate = sessionsRepository.create;
  const expirations: Date[] = [];
  sessionsRepository.create = (async (data: { expiresAt: Date }) => {
    expirations.push(data.expiresAt);
    return {} as never;
  }) as unknown as typeof sessionsRepository.create;
  const now = Date.now();
  try {
    const service = new SessionsService();
    await service.createSession("00000000-0000-4000-8000-000000000001", {}, false);
    await service.createSession("00000000-0000-4000-8000-000000000001", {}, true);
    assert.ok(Math.abs(expirations[0]!.getTime() - now - env.SESSION_SHORT_TTL_HOURS * 3_600_000) < 2_000);
    assert.ok(Math.abs(expirations[1]!.getTime() - now - env.SESSION_TTL_DAYS * 86_400_000) < 2_000);
    assert.equal(getSessionCookieOptions(false).maxAge, env.SESSION_SHORT_TTL_HOURS * 3_600);
    assert.equal(getSessionCookieOptions(true).maxAge, env.SESSION_TTL_DAYS * 86_400);
  } finally {
    sessionsRepository.create = originalCreate;
  }
});
