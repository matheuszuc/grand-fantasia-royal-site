import assert from "node:assert/strict";
import test from "node:test";

import { sessionCookieName } from "../../config/cookies.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { authService } from "../auth/auth.service.js";
import { sessionsService } from "../sessions/sessions.service.js";
import { csrfService } from "./csrf.service.js";
import { securityEventsService } from "./security-events.service.js";

const user = {
  id: "00000000-0000-4000-8000-000000000001",
  status: "active"
};
const SESSION_TOKEN_A = "a".repeat(43);
const SESSION_TOKEN_B = "b".repeat(43);

test("emissoes CSRF concorrentes da mesma sessao nao se invalidam", async (t) => {
  let savedHash: string | null = null;
  t.mock.method(sessionsService, "findValidSession", async () => ({
    id: "session-a",
    user,
    csrfTokenHash: savedHash
  }) as never);
  t.mock.method(sessionsService, "setCsrfTokenHash", async (_sessionId: string, hash: string) => {
    savedHash = hash;
    return {} as never;
  });
  t.mock.method(sessionsService, "touch", async () => ({} as never));

  const [first, second] = await Promise.all([
    authService.issueCsrfToken(SESSION_TOKEN_A),
    authService.issueCsrfToken(SESSION_TOKEN_A)
  ]);

  assert.equal(first, second);
  assert.equal(csrfService.verifyToken(first, savedHash), true);
  assert.equal(csrfService.verifyToken(second, savedHash), true);
});

test("logout e novo login nao reutilizam o token CSRF da sessao anterior", () => {
  const firstSessionToken = csrfService.deriveTokenForSession(SESSION_TOKEN_A);
  const secondSessionToken = csrfService.deriveTokenForSession(SESSION_TOKEN_B);
  const secondSessionHash = csrfService.hashToken(secondSessionToken);

  assert.notEqual(firstSessionToken, secondSessionToken);
  assert.equal(csrfService.verifyToken(firstSessionToken, secondSessionHash), false);
  assert.equal(csrfService.verifyToken(secondSessionToken, secondSessionHash), true);
});

test("abas da mesma sessao recebem o mesmo token sem compartilhar estado no frontend", () => {
  const tabOne = csrfService.deriveTokenForSession("shared-session-token");
  const tabTwo = csrfService.deriveTokenForSession("shared-session-token");

  assert.equal(tabOne, tabTwo);
  assert.equal(csrfService.verifyToken(tabOne, csrfService.hashToken(tabTwo)), true);
});

function requestWithCsrf(csrfToken?: string) {
  return {
    cookies: { [sessionCookieName]: SESSION_TOKEN_A },
    headers: {
      ...(csrfToken ? { "x-csrf-token": csrfToken } : {}),
      origin: "https://gfroyal.com",
      referer: "https://gfroyal.com/painel/passe-de-batalha",
      "user-agent": "test-agent"
    },
    ip: "127.0.0.1",
    method: "POST",
    url: "/api/daily-login/visit"
  };
}

test("POST autenticado aceita o CSRF correspondente a sessao atual", async (t) => {
  const token = csrfService.deriveTokenForSession(SESSION_TOKEN_A);
  t.mock.method(sessionsService, "findValidSession", async () => ({
    userId: user.id,
    csrfTokenHash: csrfService.hashToken(token)
  }) as never);

  await assert.doesNotReject(requireCsrf(requestWithCsrf(token) as never, {} as never));
});

for (const failure of [
  { name: "ausente", token: undefined, reasonCode: "CSRF_TOKEN_MISSING" },
  { name: "incompativel", token: "token-de-outra-sessao", reasonCode: "CSRF_MISMATCH" }
] as const) {
  test(`POST com token CSRF ${failure.name} continua bloqueado e auditado`, async (t) => {
    const validToken = csrfService.deriveTokenForSession(SESSION_TOKEN_A);
    const events: Array<Record<string, unknown>> = [];
    t.mock.method(sessionsService, "findValidSession", async () => ({
      userId: user.id,
      csrfTokenHash: csrfService.hashToken(validToken)
    }) as never);
    t.mock.method(securityEventsService, "record", async (event: unknown) => {
      events.push(event as unknown as Record<string, unknown>);
      return {} as never;
    });

    await assert.rejects(
      requireCsrf(requestWithCsrf(failure.token) as never, {} as never),
      (error: unknown) => (error as { statusCode?: number; code?: string }).statusCode === 403 &&
        (error as { code?: string }).code === "CSRF_FAILED"
    );
    assert.equal(events.length, 1);
    assert.deepEqual(events[0]?.metadata, {
      reasonCode: failure.reasonCode,
      origin: "https://gfroyal.com",
      referer: "https://gfroyal.com/painel/passe-de-batalha",
      method: "POST",
      path: "/api/daily-login/visit"
    });
    assert.equal(JSON.stringify(events[0]).includes(validToken), false);
    assert.equal(JSON.stringify(events[0]).includes(SESSION_TOKEN_A), false);
  });
}

test("sessao expirada falha como UNAUTHORIZED antes da validacao CSRF", async (t) => {
  const record = t.mock.method(securityEventsService, "record", async () => ({} as never));
  t.mock.method(sessionsService, "findValidSession", async () => null);

  await assert.rejects(
    requireCsrf(requestWithCsrf("qualquer-token") as never, {} as never),
    (error: unknown) => (error as { statusCode?: number; code?: string }).statusCode === 401 &&
      (error as { code?: string }).code === "UNAUTHORIZED"
  );
  assert.equal(record.mock.callCount(), 0);
});
