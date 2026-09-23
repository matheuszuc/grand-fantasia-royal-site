import { env, isProduction } from "./env.js";

const secondsPerDay = 24 * 60 * 60;

// Em producao o cookie de sessao sempre usa o prefixo __Host-: o navegador so o aceita
// com Secure, Path=/ e sem Domain, impedindo que um subdominio injete ou sobrescreva a
// sessao. Fora de producao (HTTP em localhost) o prefixo seria rejeitado pelo navegador.
export function resolveSessionCookieName(configuredName: string, production: boolean) {
  return production && !configuredName.startsWith("__Host-") ? `__Host-${configuredName}` : configuredName;
}

export const sessionCookieName = resolveSessionCookieName(env.SESSION_COOKIE_NAME, isProduction);
export const discordOauthStateCookieName = "gfr_discord_oauth_state";
export const registrationDiscordGrantCookieName = "gfr_registration_discord";
export const registrationDiscordOauthStateCookieName = "gfr_registration_discord_oauth_state";

// sameSite="none" exige secure=true (navegadores rejeitam None sem HTTPS).
// Usado quando frontend e backend estao em dominios diferentes (ex: Netlify +
// Railway). Com "lax" mantemos o comportamento anterior: secure so em producao.
function getCookieSameSiteOptions() {
  if (env.COOKIE_SAME_SITE === "none") {
    return { sameSite: "none" as const, secure: true };
  }

  return { sameSite: "lax" as const, secure: isProduction };
}

export function getSessionCookieOptions(rememberMe = false) {
  return {
    httpOnly: true,
    ...getCookieSameSiteOptions(),
    path: "/",
    maxAge: rememberMe ? env.SESSION_TTL_DAYS * secondsPerDay : env.SESSION_SHORT_TTL_HOURS * 60 * 60
  };
}

export function getClearSessionCookieOptions() {
  return {
    httpOnly: true,
    ...getCookieSameSiteOptions(),
    path: "/"
  };
}

export function getDiscordOauthStateCookieOptions() {
  return {
    httpOnly: true,
    ...getCookieSameSiteOptions(),
    path: "/api/integrations/discord",
    maxAge: 10 * 60
  };
}

export function getClearDiscordOauthStateCookieOptions() {
  return {
    httpOnly: true,
    ...getCookieSameSiteOptions(),
    path: "/api/integrations/discord"
  };
}

export function getRegistrationDiscordGrantCookieOptions() {
  return {
    httpOnly: true,
    ...getCookieSameSiteOptions(),
    path: "/api/integrations/discord",
    maxAge: 30 * 60
  };
}

export function getClearRegistrationDiscordGrantCookieOptions() {
  return {
    httpOnly: true,
    ...getCookieSameSiteOptions(),
    path: "/api/integrations/discord"
  };
}

export function getRegistrationDiscordOauthStateCookieOptions() {
  return {
    httpOnly: true,
    ...getCookieSameSiteOptions(),
    path: "/api/integrations/discord",
    maxAge: 10 * 60
  };
}

export function getClearRegistrationDiscordOauthStateCookieOptions() {
  return {
    httpOnly: true,
    ...getCookieSameSiteOptions(),
    path: "/api/integrations/discord"
  };
}
