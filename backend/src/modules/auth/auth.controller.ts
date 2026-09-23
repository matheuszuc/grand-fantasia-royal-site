import type { FastifyReply, FastifyRequest } from "fastify";

import {
  getClearSessionCookieOptions,
  getRegistrationDiscordGrantCookieOptions,
  registrationDiscordGrantCookieName,
  sessionCookieName
} from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { createRegistrationDiscordGrant } from "../integrations/registration-discord-grant.js";
import { authService, isChallengeResult } from "./auth.service.js";
import { AppError } from "../../utils/safe-error.js";
import { runWithUniformTiming } from "../../utils/uniform-timing.js";
import { recaptchaFallbackSchema } from "./auth.schemas.js";

function getRequestInfo(request: FastifyRequest) {
  return {
    requestId: request.id,
    ip: request.ip,
    userAgent: request.headers["user-agent"]
  };
}

function getSingleHeaderValue(value: string | string[] | undefined) {
  if (Array.isArray(value)) {
    return value[0];
  }

  return value;
}

function sendRegistrationPending(reply: FastifyReply) {
  return reply.status(200).send({ pendingVerification: true, code: "PENDING_VERIFICATION",
    retryAfterSeconds: env.EMAIL_VERIFICATION_RESEND_COOLDOWN_SECONDS });
}

function uniformTimingOptions(request: FastifyRequest, flow: string) {
  return {
    targetMs: env.AUTH_UNIFORM_RESPONSE_MS,
    jitterMs: env.AUTH_UNIFORM_RESPONSE_JITTER_MS,
    onLateFailure: (error: unknown) => {
      const code = error instanceof AppError ? error.code : "INTERNAL_ERROR";
      request.log.warn({ code, flow }, "Auth flow failed after uniform response deadline");
    }
  };
}

const registrationGenericErrorCodes = ["CONFLICT", "GAME_LOGIN_LINKED", "GAME_LOGIN_PENDING",
  "EMAIL_DELIVERY_FAILED_AFTER_CREATE"];

export async function registerController(request: FastifyRequest, reply: FastifyReply) {
  const outcome = await runWithUniformTiming(
    () => authService.register(request.body, getRequestInfo(request)),
    uniformTimingOptions(request, "register")
  );

  if (outcome.status === "done" && isChallengeResult(outcome.value)) {
    return reply.status(200).send(outcome.value);
  }
  if (outcome.status === "error" && !(outcome.error instanceof AppError
    && registrationGenericErrorCodes.includes(outcome.error.code))) {
    throw outcome.error;
  }
  // Same status, body, cookies and timing for existing, new and unavailable registrations.
  return sendRegistrationPending(reply);
}

function sendVerifiedEmail(reply: FastifyReply, result: Awaited<ReturnType<typeof authService.verifyEmail>>) {
  const { verifiedUserId, ...response } = result;
  const discordRegistrationRequired = Boolean(verifiedUserId && env.DISCORD_CLIENT_SECRET);
  if (verifiedUserId && env.DISCORD_CLIENT_SECRET) {
    reply.setCookie(registrationDiscordGrantCookieName,
      createRegistrationDiscordGrant(verifiedUserId, env.DISCORD_CLIENT_SECRET),
      getRegistrationDiscordGrantCookieOptions());
  }
  return reply.send({ ...response, discordRegistrationRequired });
}

export async function loginController(request: FastifyRequest, reply: FastifyReply) {
  const result = await authService.login(request.body, getRequestInfo(request));

  // Intermediate reCAPTCHA score: no session yet, client must submit the code.
  if (isChallengeResult(result)) {
    reply.status(200).send(result);
    return;
  }

  reply
    .setCookie(sessionCookieName, result.sessionToken, result.cookieOptions)
    .send({ user: result.user });
}

// Completes a login or register held behind an e-mail fallback challenge. Routes
// by purpose and applies the same session/cookie side effects as the original
// endpoint would have.
export async function recaptchaFallbackController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const { challengeToken, code, purpose, password } = recaptchaFallbackSchema.parse(request.body);
  const requestInfo = getRequestInfo(request);

  if (purpose === "login") {
    const result = await authService.completeLoginFallback(challengeToken, code, requestInfo);
    reply
      .setCookie(sessionCookieName, result.sessionToken, result.cookieOptions)
      .send({ user: result.user });
    return;
  }

  // purpose === "register"
  await authService.completeRegisterFallback(challengeToken, code, password, requestInfo);
  return sendRegistrationPending(reply);
}

export async function logoutController(request: FastifyRequest, reply: FastifyReply) {
  const sessionToken = request.cookies[sessionCookieName];
  const csrfToken = getSingleHeaderValue(request.headers["x-csrf-token"]);

  await authService.logout(sessionToken, csrfToken, getRequestInfo(request));

  reply
    .clearCookie(sessionCookieName, getClearSessionCookieOptions())
    .send({ success: true });
}

export async function resendVerificationController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const outcome = await runWithUniformTiming(
    () => authService.resendVerification(request.body, getRequestInfo(request)),
    uniformTimingOptions(request, "resend_verification")
  );

  if (outcome.status === "error") throw outcome.error;
  reply.send(outcome.status === "done" ? outcome.value : authService.resendVerificationGenericResponse());
}

export async function verifyEmailController(request: FastifyRequest, reply: FastifyReply) {
  const result = await authService.verifyEmail(request.body, getRequestInfo(request));

  sendVerifiedEmail(reply, result);
}

export async function verifyEmailCodeController(request: FastifyRequest, reply: FastifyReply) {
  const result = await authService.verifyEmailCode(request.body, getRequestInfo(request));

  sendVerifiedEmail(reply, result);
}

export async function forgotPasswordController(request: FastifyRequest, reply: FastifyReply) {
  const outcome = await runWithUniformTiming(
    () => authService.forgotPassword(request.body, getRequestInfo(request)),
    uniformTimingOptions(request, "forgot_password")
  );

  if (outcome.status === "error") throw outcome.error;
  reply.send(outcome.status === "done" ? outcome.value : authService.forgotPasswordGenericResponse());
}

export async function resetPasswordController(request: FastifyRequest, reply: FastifyReply) {
  const result = await authService.resetPassword(request.body, getRequestInfo(request));

  reply.send(result);
}

export async function changePasswordController(request: FastifyRequest, reply: FastifyReply) {
  const sessionToken = request.cookies[sessionCookieName];
  const result = await authService.changePassword(sessionToken, request.body, getRequestInfo(request));

  reply
    .clearCookie(sessionCookieName, getClearSessionCookieOptions())
    .send(result);
}

export async function csrfController(request: FastifyRequest, reply: FastifyReply) {
  const sessionToken = request.cookies[sessionCookieName];
  const csrfToken = await authService.issueCsrfToken(sessionToken, getRequestInfo(request));

  reply.send({ csrfToken });
}

export async function getMeController(request: FastifyRequest, reply: FastifyReply) {
  const sessionToken = request.cookies[sessionCookieName];
  const user = await authService.getCurrentUser(sessionToken, getRequestInfo(request));

  reply.send({ user });
}
