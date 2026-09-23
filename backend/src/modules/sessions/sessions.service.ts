import type { Prisma } from "@prisma/client";
import { sessionsRepository } from "./sessions.repository.js";
import { tokenService } from "../security/token.service.js";
import { env } from "../../config/env.js";

type RequestInfo = {
  ip?: string;
  userAgent?: string;
};

const millisecondsPerDay = 24 * 60 * 60 * 1000;

export class SessionsService {
  async findValidSession(sessionToken: string) {
    const sessionTokenHash = tokenService.hashToken(sessionToken);
    return sessionsRepository.findActiveByTokenHash(sessionTokenHash);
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
