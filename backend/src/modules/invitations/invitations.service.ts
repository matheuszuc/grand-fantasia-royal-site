import { randomBytes } from "node:crypto";

import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { gfDatabaseService } from "../game-delivery/gf-database.service.js";
import { fromDatabaseDate, getSaoPauloDateKey, toDatabaseDate } from "../daily-login/daily-login.logic.js";
import { calculateInvitationActivity, previousDateKey } from "./invitation-activity.logic.js";

export const INVITATION_VALID_STREAK_DAYS = 5;
export const ADMIN_SUMMARY_MAX_INVITERS = 500;

export function generateOpaqueInvitationCode() {
  return randomBytes(24).toString("base64url");
}

export class InvitationsService {
  async getOrCreateCode(inviterUserId: string) {
    const existing = await prisma.invitationCode.findUnique({ where: { inviterUserId } });
    if (existing) return existing;

    try {
      return await prisma.invitationCode.create({
        data: { inviterUserId, code: generateOpaqueInvitationCode() }
      });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        const raced = await prisma.invitationCode.findUnique({ where: { inviterUserId } });
        if (raced) return raced;
      }
      throw error;
    }
  }

  async resolveCode(code: string | undefined) {
    if (!code || code.length < 16 || code.length > 64 || !/^[A-Za-z0-9_-]+$/.test(code)) return null;
    return prisma.invitationCode.findUnique({
      where: { code },
      select: { id: true, inviterUserId: true }
    });
  }

  async recordMissionActivity(userId: string, sourceReference: string, occurredAt: Date) {
    const invitation = await prisma.invitation.findUnique({
      where: { invitedUserId: userId },
      select: { id: true }
    });
    if (!invitation) return false;

    try {
      await prisma.invitationMissionEvent.create({
        data: {
          invitationId: invitation.id,
          sourceReference,
          activityDate: toDatabaseDate(getSaoPauloDateKey(occurredAt))
        }
      });
      return true;
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        return false;
      }
      throw error;
    }
  }

  async runDailySnapshots(now = new Date()) {
    const activityDateKey = previousDateKey(getSaoPauloDateKey(now));
    const activityDate = toDatabaseDate(activityDateKey);
    const invitations = await prisma.invitation.findMany({
      where: {
        invited: {
          status: "active",
          gameAccounts: { some: { status: "linked" } }
        }
      },
      include: {
        invited: {
          select: {
            gameAccounts: {
              where: { status: "linked" },
              orderBy: { linkedAt: "asc" },
              take: 1,
              select: { gameLogin: true }
            }
          }
        }
      }
    });
    const logins = invitations.flatMap((invitation) => invitation.invited.gameAccounts.map((account) => account.gameLogin));
    const metrics = await gfDatabaseService.getCharacterActivityByAccountLogins(logins);
    const metricsByLogin = new Map(metrics.map((row) => [row.accountName, row]));
    let processed = 0;
    let validated = 0;
    let errors = 0;

    for (const invitation of invitations) {
      try {
        const alreadyProcessed = await prisma.invitationActivitySnapshot.findUnique({
          where: { invitationId_activityDate: { invitationId: invitation.id, activityDate } },
          select: { id: true }
        });
        if (alreadyProcessed) continue;

        const login = invitation.invited.gameAccounts[0]?.gameLogin;
        if (!login) continue;
        const current = metricsByLogin.get(login) ?? {
          accountName: login,
          characterName: null,
          totalXp: 0n,
          totalGold: 0n
        };
        const [previous, missionCompleted] = await Promise.all([
          prisma.invitationActivitySnapshot.findFirst({
            where: { invitationId: invitation.id, activityDate: { lt: activityDate } },
            orderBy: { activityDate: "desc" }
          }),
          prisma.invitationMissionEvent.count({
            where: { invitationId: invitation.id, activityDate }
          }).then((count) => count > 0)
        ]);
        const result = calculateInvitationActivity({
          activityDateKey,
          previousSnapshotDateKey: fromDatabaseDate(previous?.activityDate) ?? null,
          previousTotalXp: previous?.totalXp ?? null,
          previousTotalGold: previous?.totalGold ?? null,
          totalXp: current.totalXp,
          totalGold: current.totalGold,
          missionCompleted,
          currentStreak: invitation.currentStreak,
          lastActivityDateKey: fromDatabaseDate(invitation.lastActivityDate) ?? null
        });
        const becomesValidated = !invitation.validatedAt && result.nextStreak >= INVITATION_VALID_STREAK_DAYS;

        await prisma.$transaction([
          prisma.invitationActivitySnapshot.create({
            data: {
              invitationId: invitation.id,
              activityDate,
              totalXp: current.totalXp,
              totalGold: current.totalGold,
              characterName: current.characterName,
              missionCompleted,
              active: result.active
            }
          }),
          prisma.invitation.update({
            where: { id: invitation.id },
            data: {
              currentStreak: result.nextStreak,
              lastActivityDate: result.active ? activityDate : null,
              validatedAt: becomesValidated ? now : invitation.validatedAt
            }
          })
        ]);
        processed += 1;
        if (becomesValidated) validated += 1;
      } catch (error) {
        errors += 1;
        console.error("invitation activity snapshot failed", { invitationId: invitation.id, error });
      }
    }

    return { activityDate: activityDateKey, processed, validated, errors };
  }

  // Teto de paginacao: a listagem era ilimitada. O corte e generoso; se algum dia
  // for atingido, o aviso no log sinaliza que o relatorio precisa de paginacao de
  // verdade em vez de ficar silenciosamente parcial.
  async getAdminSummary(limit = ADMIN_SUMMARY_MAX_INVITERS) {
    const inviters = await prisma.invitationCode.findMany({
      where: { invitations: { some: { invited: { status: "active" } } } },
      orderBy: { createdAt: "asc" },
      take: limit + 1,
      include: {
        inviter: { select: { id: true, name: true } },
        invitations: {
          where: { invited: { status: "active" } },
          orderBy: { createdAt: "asc" },
          include: {
            invited: { select: { id: true, name: true } },
            snapshots: { orderBy: { activityDate: "desc" }, take: 1, select: { characterName: true } }
          }
        }
      }
    });
    if (inviters.length > limit) {
      console.warn("invitation admin summary truncated", { limit });
    }
    return {
      inviters: inviters.slice(0, limit).map((entry) => ({
        userId: entry.inviter.id,
        username: entry.inviter.name,
        totalInvited: entry.invitations.length,
        invitees: entry.invitations.map((invitation) => ({
          userId: invitation.invited.id,
          username: invitation.invited.name,
          characterName: invitation.snapshots[0]?.characterName ?? null,
          currentStreak: invitation.currentStreak,
          validated: Boolean(invitation.validatedAt)
        }))
      }))
    };
  }

  buildInvitationUrl(code: string) {
    const url = new URL("/register", env.FRONTEND_URL);
    url.searchParams.set("convite", code);
    return url.toString();
  }
}

export const invitationsService = new InvitationsService();
