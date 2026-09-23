import type { Prisma } from "@prisma/client";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";

const millisecondsPerHour = 60 * 60 * 1000;

export function getIdleCutoff(now: Date) {
  return new Date(now.getTime() - env.SESSION_IDLE_TIMEOUT_HOURS * millisecondsPerHour);
}

type CreateSessionInput = {
  userId: string;
  sessionTokenHash: string;
  csrfTokenHash?: string | null;
  ipHash?: string | null;
  userAgentHash?: string | null;
  expiresAt: Date;
};

export class SessionsRepository {
  // Existe login bem-sucedido deste usuario a partir do mesmo IP (hash) desde `since`?
  // Inclui sessoes revogadas/expiradas: o que importa e o historico de acesso legitimo.
  async hasSessionFromIpHash(userId: string, ipHash: string, since: Date) {
    const session = await prisma.session.findFirst({
      where: { userId, ipHash, createdAt: { gt: since } },
      select: { id: true }
    });
    return Boolean(session);
  }

  // Uma sessao so e valida se satisfizer AS DUAS janelas: a absoluta (expiresAt,
  // 7 dias / 12h) e a de inatividade (lastSeenAt dentro de
  // SESSION_IDLE_TIMEOUT_HOURS). Antes so a absoluta era checada, entao um cookie
  // vazado valia a janela inteira mesmo com a conta parada por dias.
  findActiveByTokenHash(sessionTokenHash: string, now = new Date()) {
    return prisma.session.findFirst({
      where: {
        sessionTokenHash,
        revokedAt: null,
        expiresAt: {
          gt: now
        },
        lastSeenAt: {
          gt: getIdleCutoff(now)
        }
      },
      include: {
        user: true
      }
    });
  }

  touch(sessionId: string) {
    return prisma.session.update({
      where: { id: sessionId },
      data: {
        lastSeenAt: new Date()
      }
    });
  }

  create(input: CreateSessionInput, database: Prisma.TransactionClient = prisma) {
    return database.session.create({
      data: {
        userId: input.userId,
        sessionTokenHash: input.sessionTokenHash,
        csrfTokenHash: input.csrfTokenHash ?? null,
        ipHash: input.ipHash ?? null,
        userAgentHash: input.userAgentHash ?? null,
        expiresAt: input.expiresAt
      }
    });
  }

  revoke(sessionId: string, reason: string) {
    return prisma.session.update({
      where: { id: sessionId },
      data: {
        revokedAt: new Date(),
        revokedReason: reason
      }
    });
  }

  setCsrfTokenHash(sessionId: string, csrfTokenHash: string) {
    return prisma.session.update({
      where: { id: sessionId },
      data: {
        csrfTokenHash
      }
    });
  }

  revokeActiveByUserId(userId: string, reason: string) {
    return prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null
      },
      data: {
        revokedAt: new Date(),
        revokedReason: reason
      }
    });
  }

  revokeActiveByUserIdExceptSession(userId: string, exceptSessionId: string, reason: string) {
    return prisma.session.updateMany({
      where: {
        userId,
        revokedAt: null,
        id: { not: exceptSessionId }
      },
      data: {
        revokedAt: new Date(),
        revokedReason: reason
      }
    });
  }

  revokeExpired(now = new Date(), reason = "expired") {
    return prisma.session.updateMany({
      where: {
        revokedAt: null,
        OR: [{ expiresAt: { lte: now } }, { lastSeenAt: { lte: getIdleCutoff(now) } }]
      },
      data: {
        revokedAt: now,
        revokedReason: reason
      }
    });
  }
}

export const sessionsRepository = new SessionsRepository();
