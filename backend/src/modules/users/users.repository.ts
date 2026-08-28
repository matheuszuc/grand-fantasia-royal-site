import { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";

export class UsersRepository {
  findById(id: string) {
    return prisma.user.findUnique({
      where: { id }
    });
  }

  findByNormalizedEmail(emailNormalized: string) {
    return prisma.user.findUnique({
      where: { emailNormalized }
    });
  }

  create(data: Prisma.UserCreateInput) {
    return prisma.user.create({ data });
  }

  updateLoginSuccess(id: string) {
    return prisma.user.update({
      where: { id },
      data: {
        failedLoginCount: 0,
        lastFailedLoginAt: null,
        lockedUntil: null,
        lastLoginAt: new Date()
      }
    });
  }

  recordLoginFailure(id: string, failedLoginCount: number, lockedUntil: Date | null) {
    return prisma.user.update({
      where: { id },
      data: {
        failedLoginCount,
        lastFailedLoginAt: new Date(),
        lockedUntil
      }
    });
  }

  async incrementLoginFailureAtomic(
    id: string,
    maxFailures: number,
    maxThrottleMinutes: number,
    baseThrottleSeconds = 2
  ) {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT 1 FROM "users" WHERE "id" = ${id}::uuid FOR UPDATE`;
      const user = await tx.user.findUniqueOrThrow({ where: { id } });
      const now = new Date();
      // Uma janela longa sem falhas reinicia a progressao; o simples fim do atraso
      // curto nao reinicia o contador, permitindo backoff exponencial real.
      const failureWindowExpired = !user.lastFailedLoginAt ||
        now.getTime() - user.lastFailedLoginAt.getTime() >= maxThrottleMinutes * 60_000;
      const newCount = (failureWindowExpired ? 0 : user.failedLoginCount) + 1;
      const throttleStep = Math.max(0, newCount - maxFailures);
      const throttleSeconds = newCount >= maxFailures
        ? Math.min(maxThrottleMinutes * 60, baseThrottleSeconds * 2 ** throttleStep)
        : 0;
      const lockedUntil = throttleSeconds > 0
        ? new Date(now.getTime() + throttleSeconds * 1000)
        : null;

      return tx.user.update({
        where: { id },
        data: { failedLoginCount: newCount, lockedUntil, lastFailedLoginAt: now }
      });
    });
  }

  markEmailVerified(id: string, verifiedAt: Date) {
    return prisma.user.update({
      where: { id },
      data: {
        emailVerifiedAt: verifiedAt,
        status: "active"
      }
    });
  }

}

export const usersRepository = new UsersRepository();
