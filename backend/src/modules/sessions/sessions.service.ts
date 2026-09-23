import type { Prisma } from "@prisma/client";
import { sessionsRepository } from "./sessions.repository.js";
import { tokenService } from "../security/token.service.js";
import { env } from "../../config/env.js";

type RequestInfo = {
  ip?: string;
  userAgent?: string;
};

const millisecondsPerDay = 24 * 60 * 60 * 1000;
const KNOWN_LOGIN_IP_LOOKBACK_DAYS = 90;

// Enderecos que nao identificam um visitante: loopback/privados aparecem quando o
// backend esta atras de um proxy local nao confiavel, e ai TODO visitante teria o
// mesmo IP. Nunca contam como "IP conhecido".
export function isIdentifyingIp(ip: string | undefined): ip is string {
  if (!ip) return false;
  const value = ip.toLowerCase().replace(/^::ffff:/, "");
  return !(
    value === "::1" || value === "localhost" || /^127\./.test(value) || /^10\./.test(value) ||
    /^192\.168\./.test(value) || /^172\.(1[6-9]|2\d|3[01])\./.test(value) || /^169\.254\./.test(value) ||
    /^f[cd][0-9a-f]{2}:/.test(value) || /^fe80:/.test(value)
  );
}

export class SessionsService {
  async findValidSession(sessionToken: string) {
    const sessionTokenHash = tokenService.hashToken(sessionToken);
    return sessionsRepository.findActiveByTokenHash(sessionTokenHash);
  }

  // IP de onde este usuario ja concluiu login recentemente. Usado para que o limite
  // por e-mail e o bloqueio temporario da conta (disparaveis por terceiros) nao
  // impecam o dono de entrar a partir de um local ja usado por ele.
  async isKnownLoginIp(userId: string, ip: string | undefined, now = new Date()) {
    if (!isIdentifyingIp(ip)) return false;
    const ipHash = tokenService.hashOptionalValue(ip);
    if (!ipHash) return false;
    const since = new Date(now.getTime() - KNOWN_LOGIN_IP_LOOKBACK_DAYS * millisecondsPerDay);
    return sessionsRepository.hasSessionFromIpHash(userId, ipHash, since);
  }

  touch(sessionId: string) {
    return sessionsRepository.touch(sessionId);
  }

  async createSession(userId: string, requestInfo: RequestInfo, rememberMe = false, database?: Prisma.TransactionClient) {
    const sessionToken = tokenService.generateOpaqueToken();
    const sessionTokenHash = tokenService.hashToken(sessionToken);
    const durationMs = rememberMe
      ? env.SESSION_TTL_DAYS * millisecondsPerDay
      : env.SESSION_SHORT_TTL_HOURS * 60 * 60 * 1000;
    const expiresAt = new Date(Date.now() + durationMs);

    await sessionsRepository.create({
      userId,
      sessionTokenHash,
      ipHash: tokenService.hashOptionalValue(requestInfo.ip),
      userAgentHash: tokenService.hashOptionalValue(requestInfo.userAgent),
      expiresAt
    }, database);

    return {
      sessionToken,
      expiresAt
    };
  }

  async revokeSession(sessionToken: string, reason = "logout") {
    const session = await this.findValidSession(sessionToken);

    if (!session) {
      return null;
    }

    await sessionsRepository.revoke(session.id, reason);
    return session;
  }

  setCsrfTokenHash(sessionId: string, csrfTokenHash: string) {
    return sessionsRepository.setCsrfTokenHash(sessionId, csrfTokenHash);
  }

  revokeActiveSessionsForUser(userId: string, reason: string) {
    return sessionsRepository.revokeActiveByUserId(userId, reason);
  }

  // Used on sensitive account-configuration changes (e.g. linking/unlinking
  // Discord) so any other leaked/stale session dies immediately, without
  // logging out the session that just performed the change.
  revokeOtherSessionsForUser(userId: string, exceptSessionId: string, reason: string) {
    return sessionsRepository.revokeActiveByUserIdExceptSession(userId, exceptSessionId, reason);
  }

  cleanupExpiredSessions(now = new Date()) {
    return sessionsRepository.revokeExpired(now, "expired");
  }
}

export const sessionsService = new SessionsService();
