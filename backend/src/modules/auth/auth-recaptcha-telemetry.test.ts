import assert from "node:assert/strict";
import test from "node:test";

import { authService } from "./auth.service.js";
import { usersService } from "../users/users.service.js";
import { recaptchaService } from "../security/recaptcha.service.js";
import { securityEventsService } from "../security/security-events.service.js";
import { RecaptchaError } from "../../utils/safe-error.js";

const rejection = () => new RecaptchaError(400, "RECAPTCHA_FAILED", "Verificação de segurança falhou. Tente novamente.", {
  reasonCode: "HOSTNAME_INVALID",
  score: 0.9,
  requiredScore: 0.5,
  action: "login",
  expectedAction: "login",
  actionValid: true,
  hostnameValid: false,
  timestampValid: true,
  errorCodes: []
});

test("rejeicao reCAPTCHA associa conta existente sem alterar erro publico", async (t) => {
  const records: Array<Record<string, unknown>> = [];
  t.mock.method(usersService, "findByEmail", async (email: string) => ({ id: "00000000-0000-0000-0000-000000000101", email }) as never);
  t.mock.method(recaptchaService, "verify", async () => { throw rejection(); });
  t.mock.method(securityEventsService, "record", async (event: Parameters<typeof securityEventsService.record>[0]) => { records.push(event as never); });

  await assert.rejects(
    authService.login({ email: " Jogador@Example.com ", password: "valid-password", recaptchaToken: "token" }, {}),
    (error) => error instanceof RecaptchaError && error.code === "RECAPTCHA_FAILED"
  );
  assert.equal(records[0]?.userId, "00000000-0000-0000-0000-000000000101");
  assert.equal((records[0]?.metadata as Record<string, unknown>).reasonCode, "HOSTNAME_INVALID");
  assert.equal((records[0]?.metadata as Record<string, unknown>).hostnameValid, false);
});

test("rejeicao reCAPTCHA de e-mail inexistente permanece sem userId e com resposta igual", async (t) => {
  let recorded: Record<string, unknown> | undefined;
  t.mock.method(usersService, "findByEmail", async () => null);
  t.mock.method(recaptchaService, "verify", async () => { throw rejection(); });
  t.mock.method(securityEventsService, "record", async (event: Parameters<typeof securityEventsService.record>[0]) => { recorded = event as never; });

  await assert.rejects(
    authService.login({ email: "missing@example.com", password: "valid-password", recaptchaToken: "token" }, {}),
    (error) => error instanceof RecaptchaError && error.code === "RECAPTCHA_FAILED" && error.message === "Verificação de segurança falhou. Tente novamente."
  );
  assert.equal(recorded?.userId, undefined);
});
