import { PENDING_REGISTRATION_TTL_MS } from "./password-synchronization.service.js";
import { prisma } from "../../database/prisma.js";

const daysAgo = (now: Date, days: number) => new Date(now.getTime() - days * 86_400_000);

export async function cleanupExpiredRegistrationReservations(now = new Date()) {
  const cutoff = new Date(now.getTime() - PENDING_REGISTRATION_TTL_MS);
  const expired = await prisma.pendingGameAccount.findMany({
    where: { createdAt: { lte: cutoff } }, orderBy: { createdAt: "asc" },
    take: 500, select: { userId: true, gameLogin: true }
  });
  let removed = 0;
  for (const pending of expired) {
    removed += await prisma.$transaction(async tx => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${pending.userId}))`;
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"registration:" + pending.gameLogin}))`;
      const result = await tx.pendingGameAccount.deleteMany({
        where: { userId: pending.userId, gameLogin: pending.gameLogin, createdAt: { lte: cutoff } }
      });
      return result.count;
    });
  }
  return removed;
}

export async function runDataRetention(now = new Date()) {
  const authCutoff = daysAgo(now, 30);
  const sessionCutoff = daysAgo(now, 90);
  const securityPersonalDataCutoff = daysAgo(now, 180);
  const adminPersonalDataCutoff = daysAgo(now, 365);
  const operationalCutoff = daysAgo(now, 400);
  const paymentPersonalDataCutoff = daysAgo(now, 5 * 365);
  const bucketCutoff = daysAgo(now, 2);

  const [
    sessions,
    emailTokens,
    passwordTokens,
    recaptchaChallenges,
    idempotencyKeys,
    securityBuckets,
    invitationSnapshots,
    invitationMissionEvents,
    securityEventsAnonymized,
    adminAuditsAnonymized,
    paymentAuditsAnonymized
  ] = await prisma.$transaction([
    prisma.session.deleteMany({
      where: {
        OR: [
          { expiresAt: { lt: sessionCutoff } },
          { revokedAt: { not: null, lt: sessionCutoff } }
        ]
      }
    }),
    prisma.emailVerificationToken.deleteMany({ where: { expiresAt: { lt: authCutoff } } }),
    prisma.passwordResetToken.deleteMany({ where: { expiresAt: { lt: authCutoff } } }),
    prisma.recaptchaFallbackChallenge.deleteMany({ where: { expiresAt: { lt: authCutoff } } }),
    prisma.idempotencyKey.deleteMany({ where: { expiresAt: { not: null, lt: authCutoff } } }),
    prisma.securityEventWriteBucket.deleteMany({ where: { bucketStart: { lt: bucketCutoff } } }),
    prisma.invitationActivitySnapshot.deleteMany({ where: { activityDate: { lt: operationalCutoff } } }),
    prisma.invitationMissionEvent.deleteMany({ where: { activityDate: { lt: operationalCutoff } } }),
    prisma.securityEvent.updateMany({
      where: {
        createdAt: { lt: securityPersonalDataCutoff },
        OR: [{ ipHash: { not: null } }, { userAgent: { not: null } }]
      },
      data: { ipHash: null, userAgent: null }
    }),
    prisma.adminAuditLog.updateMany({
      where: {
        createdAt: { lt: adminPersonalDataCutoff },
        OR: [{ ip: { not: null } }, { userAgent: { not: null } }]
      },
      data: { ip: null, userAgent: null }
    }),
    prisma.paymentAuditLog.updateMany({
      where: {
        createdAt: { lt: paymentPersonalDataCutoff },
        OR: [{ ipAddress: { not: null } }, { userAgent: { not: null } }]
      },
      data: { ipAddress: null, userAgent: null }
    })
  ]);

  const expiredRegistrationReservations = await cleanupExpiredRegistrationReservations(now);
  const rateLimitCounters = await prisma.rateLimitCounter.deleteMany({ where: { resetAt: { lte: now } } });
  return {
    expiredRegistrationReservations,
    rateLimitCounters: rateLimitCounters.count,
    sessions: sessions.count,
    emailTokens: emailTokens.count,
    passwordTokens: passwordTokens.count,
    recaptchaChallenges: recaptchaChallenges.count,
    idempotencyKeys: idempotencyKeys.count,
    securityBuckets: securityBuckets.count,
    invitationSnapshots: invitationSnapshots.count,
    invitationMissionEvents: invitationMissionEvents.count,
    securityEventsAnonymized: securityEventsAnonymized.count,
    adminAuditsAnonymized: adminAuditsAnonymized.count,
    paymentAuditsAnonymized: paymentAuditsAnonymized.count
  };
}
