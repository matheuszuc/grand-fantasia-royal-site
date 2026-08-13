import type { FastifyReply, FastifyRequest } from "fastify";

import {
  discordOauthStateCookieName,
  getClearDiscordOauthStateCookieOptions,
  getDiscordOauthStateCookieOptions,
  sessionCookieName
} from "../../config/cookies.js";
import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { discordCallbackQuerySchema, discordConnectQuerySchema } from "./discord.schemas.js";
import { discordIntegrationService } from "./discord.service.js";
import { createOauthState, verifyOauthState } from "./oauth-state.js";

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

function frontendResultUrl(result: string, returnTo: "integrations" | "daily-login" | "battle-pass") {
  const path = returnTo === "daily-login"
    ? "/painel/login-diario"
    : returnTo === "battle-pass"
      ? "/painel/passe-de-batalha"
      : "/painel/integracoes";
  const url = new URL(path, env.FRONTEND_URL);
  url.searchParams.set("discord", result);
  return url.toString();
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
  const user = await getVerifiedUser(request);
  const query = discordCallbackQuerySchema.parse(request.query);
  let returnTo: "integrations" | "daily-login" | "battle-pass" = "integrations";

  reply.clearCookie(discordOauthStateCookieName, getClearDiscordOauthStateCookieOptions());

  try {
    returnTo = verifyOauthState({
      cookieValue: request.cookies[discordOauthStateCookieName],
      state: query.state,
      userId: user.id,
      secret: discordIntegrationService.getStateSecret()
    });

    if (query.error || !query.code) {
      throw new AppError(400, "DISCORD_OAUTH_FAILED", "Autorizacao do Discord cancelada.");
    }

    const profile = await discordIntegrationService.exchangeCode(query.code);
    await discordIntegrationService.link(user.id, profile);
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
  reply.send(await discordIntegrationService.disconnect(user.id));
}
