import type { FastifyReply, FastifyRequest } from "fastify";

import {
  discordOauthStateCookieName,
  getClearDiscordOauthStateCookieOptions,
  getClearRegistrationDiscordGrantCookieOptions,
  getClearRegistrationDiscordOauthStateCookieOptions,
  getDiscordOauthStateCookieOptions,
  getRegistrationDiscordOauthStateCookieOptions,
  registrationDiscordGrantCookieName,
  registrationDiscordOauthStateCookieName,
  sessionCookieName
} from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { sessionsService } from "../sessions/sessions.service.js";
import { discordCallbackQuerySchema, discordConnectQuerySchema } from "./discord.schemas.js";
import { discordIntegrationService } from "./discord.service.js";
import { createOauthState, verifyOauthState } from "./oauth-state.js";
import { verifyRegistrationDiscordGrant } from "./registration-discord-grant.js";

function getRequestInfo(request: FastifyRequest) {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    requestId: request.id,
    method: request.method,
    path: request.routeOptions.url ?? request.url
  };
}

async function getVerifiedUser(request: FastifyRequest) {
  const user = await authService.getCurrentUser(
    request.cookies[sessionCookieName],
    getRequestInfo(request)
  );
  await authService.requireVerifiedUser(user, getRequestInfo(request));

  return user;
}

// Linking/unlinking Discord is a sensitive account-configuration change, so any
// other active session (e.g. a stale/leaked token) is revoked, mirroring the
// session rotation already done on password change. The session that just
// performed the change is kept alive.
async function revokeOtherSessionsAfterDiscordChange(request: FastifyRequest, userId: string, reason: string) {
  const session = await sessionsService.findValidSession(request.cookies[sessionCookieName] ?? "");
  if (!session) {
    return;
  }
  await sessionsService.revokeOtherSessionsForUser(userId, session.id, reason);
}

function frontendResultUrl(result: string, returnTo: "integrations" | "daily-login" | "battle-pass" | "register") {
  const path = returnTo === "register"
    ? "/register/discord"
    : returnTo === "daily-login"
    ? "/painel/login-diario"
    : returnTo === "battle-pass"
      ? "/painel/passe-de-batalha"
      : "/painel/integracoes";
  const url = new URL(path, env.FRONTEND_URL);
  url.searchParams.set("discord", result);
  return url.toString();
}

function getRegistrationGrant(request: FastifyRequest) {
  return verifyRegistrationDiscordGrant(
    request.cookies[registrationDiscordGrantCookieName],
    discordIntegrationService.getStateSecret()
  );
}

export async function getRegistrationDiscordStatusController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const grant = getRegistrationGrant(request);
  const user = await prisma.user.findUnique({
    where: { id: grant.userId },
    select: { email: true, discordUserId: true }
  });

  if (!user) {
    throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");
  }

  reply.send({ email: user.email, linked: Boolean(user.discordUserId) });
}

export async function getRegistrationDiscordConnectController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const grant = getRegistrationGrant(request);
  const user = await prisma.user.findUnique({
    where: { id: grant.userId },
    select: { discordUserId: true }
  });

  // A autorizacao de cadastro serve para UM vinculo. Depois dele, uma copia do
  // cookie nao pode iniciar novo fluxo OAuth para a conta.
  if (!user || user.discordUserId) {
    reply.clearCookie(registrationDiscordGrantCookieName, getClearRegistrationDiscordGrantCookieOptions());
    throw new AppError(401, "REGISTRATION_DISCORD_EXPIRED", "Etapa de cadastro expirada.");
  }

  const { state, cookieValue } = createOauthState(
    grant.userId,
    discordIntegrationService.getStateSecret(),
    "register"
  );

  reply.setCookie(
    registrationDiscordOauthStateCookieName,
    cookieValue,
    getRegistrationDiscordOauthStateCookieOptions()
  );
  reply.send({ authorizationUrl: discordIntegrationService.buildAuthorizationUrl(state) });
}

export async function completeRegistrationDiscordController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  getRegistrationGrant(request);

  reply
    .clearCookie(
      registrationDiscordGrantCookieName,
      getClearRegistrationDiscordGrantCookieOptions()
    )
    .send({ success: true });
}

export async function getDiscordStatusController(request: FastifyRequest, reply: FastifyReply) {
  const user = await getVerifiedUser(request);
  reply.send(await discordIntegrationService.getStatus(user.id));
}

export async function getDiscordConnectController(request: FastifyRequest, reply: FastifyReply) {
  const user = await getVerifiedUser(request);
  const query = discordConnectQuerySchema.parse(request.query);
  const { state, cookieValue } = createOauthState(
    user.id,
    discordIntegrationService.getStateSecret(),
    query.returnTo
  );

  reply.setCookie(discordOauthStateCookieName, cookieValue, getDiscordOauthStateCookieOptions());
  reply.send({ authorizationUrl: discordIntegrationService.buildAuthorizationUrl(state) });
}

export async function getDiscordCallbackController(request: FastifyRequest, reply: FastifyReply) {
  const query = discordCallbackQuerySchema.parse(request.query);
  const registrationOauthCookie = request.cookies[registrationDiscordOauthStateCookieName];

  if (registrationOauthCookie) {
    reply.clearCookie(
      registrationDiscordOauthStateCookieName,
      getClearRegistrationDiscordOauthStateCookieOptions()
    );

    try {
      const grant = getRegistrationGrant(request);
      const returnTo = verifyOauthState({
        cookieValue: registrationOauthCookie,
        state: query.state,
        userId: grant.userId,
        secret: discordIntegrationService.getStateSecret()
      });
      if (returnTo !== "register") {
        throw new AppError(400, "DISCORD_OAUTH_INVALID_STATE", "Estado OAuth invalido.");
      }

      if (query.error || !query.code) {
        throw new AppError(400, "DISCORD_OAUTH_FAILED", "Autorizacao do Discord cancelada.");
      }

      const profile = await discordIntegrationService.exchangeCode(query.code);
      await discordIntegrationService.link(grant.userId, profile);
      reply.redirect(frontendResultUrl("connected", "register"));
    } catch (error) {
      const code = error instanceof AppError ? error.code : "DISCORD_OAUTH_FAILED";
      request.log.warn({ code }, "Registration Discord OAuth callback failed");
      reply.redirect(frontendResultUrl(code, "register"));
    }
    return;
  }

  const user = await getVerifiedUser(request);
  let returnTo: "integrations" | "daily-login" | "battle-pass" = "integrations";

  reply.clearCookie(discordOauthStateCookieName, getClearDiscordOauthStateCookieOptions());

  try {
    const verifiedReturnTo = verifyOauthState({
      cookieValue: request.cookies[discordOauthStateCookieName],
      state: query.state,
      userId: user.id,
      secret: discordIntegrationService.getStateSecret()
    });
    if (verifiedReturnTo === "register") {
      throw new AppError(400, "DISCORD_OAUTH_INVALID_STATE", "Estado OAuth invalido.");
    }
    returnTo = verifiedReturnTo;

    if (query.error || !query.code) {
      throw new AppError(400, "DISCORD_OAUTH_FAILED", "Autorizacao do Discord cancelada.");
    }

    const profile = await discordIntegrationService.exchangeCode(query.code);
    await discordIntegrationService.link(user.id, profile);
    await revokeOtherSessionsAfterDiscordChange(request, user.id, "discord_linked");
    reply.redirect(frontendResultUrl("connected", returnTo));
  } catch (error) {
    const code = error instanceof AppError ? error.code : "DISCORD_OAUTH_FAILED";
    request.log.warn({ code, userId: user.id }, "Discord OAuth callback failed");
    reply.redirect(frontendResultUrl(code, returnTo));
  }
}

export async function deleteDiscordConnectionController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const user = await getVerifiedUser(request);
  const result = await discordIntegrationService.disconnect(user.id);
  await revokeOtherSessionsAfterDiscordChange(request, user.id, "discord_unlinked");
  reply.send(result);
}
