import type { Prisma, User } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import {
  createGamePasswordHash,
  gameAccountService,
  type GameAccountIdentity
} from "../game-account/game-account.service.js";
import { passwordService } from "./password.service.js";
import { gfCompatiblePasswordSchema } from "./password-policy.js";
import { securityEventsService } from "./security-events.service.js";
import {
  decryptPendingGamePasswordHash,
  encryptPendingGamePasswordHash
} from "./pending-game-account-crypto.js";

export const PENDING_REGISTRATION_TTL_MS = 48 * 60 * 60 * 1000;
export function pendingRegistrationExpired(pending: { createdAt: Date }, now = Date.now()) {
  return pending.createdAt.getTime() + PENDING_REGISTRATION_TTL_MS <= now;
}

// Internal reason for a verification that failed only because the game-account
// reservation (and its temporary game hash) is gone. Publicly it stays
// INVALID_OR_EXPIRED_TOKEN; telemetry must not blame the token/code.
export const REGISTRATION_RESERVATION_EXPIRED = "REGISTRATION_RESERVATION_EXPIRED";

export class RegistrationReservationExpiredError extends AppError {
  readonly reason = REGISTRATION_RESERVATION_EXPIRED;
  constructor(message: string) {
    super(400, "INVALID_OR_EXPIRED_TOKEN", message);
  }
}

export type PendingRegistrationState = "linked" | "usable" | "missing" | "expired";

async function releaseExpiredReservation(tx: Prisma.TransactionClient, gameLogin: string) {
  await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"registration:" + gameLogin}))`;
  await tx.pendingGameAccount.deleteMany({ where: { gameLogin,
    createdAt: { lte: new Date(Date.now() - PENDING_REGISTRATION_TTL_MS) } } });
}

export type PasswordSynchronizationSource =
  | "SITE_CHANGE"
  | "SITE_RESET"
  | "ADMIN_TRANSFER"
  | "ADMIN_RESET"
  | "REGISTER";

export type PasswordSynchronizationRequestInfo = {
  requestId?: string;
  ip?: string;
  userAgent?: string;
};

type SiteMutation = (
  tx: Prisma.TransactionClient,
  input: { passwordHash: string; now: Date }
) => Promise<{ revokedSessions: number } | void>;

export async function runCompensatedUpdate<T>(input: {
  updateGame: () => Promise<void>;
  updateSite: () => Promise<T>;
  compensateGame: () => Promise<void>;
}) {
  await input.updateGame();
  try {
    return await input.updateSite();
  } catch (siteError) {
    try {
      await input.compensateGame();
    } catch {
      throw new AppError(
        503,
        "PASSWORD_SYNC_FAILED",
        "Falha critica ao sincronizar a senha. Entre em contato com o suporte."
      );
    }
    throw siteError;
  }
}

export class PasswordSynchronizationService {
  async createSynchronizedAccount(input: {
    gameLogin: string;
    email: string;
    password: string;
    termsAcceptedAt: Date;
    requestInfo: PasswordSynchronizationRequestInfo;
    invitation?: { invitationCodeId: string; inviterUserId: string } | null;
  }): Promise<User> {
    if (!env.GAME_ACCOUNT_CREATION_ENABLED) {
      throw new AppError(503, "PASSWORD_SYNC_FAILED", "A criacao de conta do jogo esta indisponivel.");
    }

    gfCompatiblePasswordSchema.parse(input.password);
    const passwordHash = await passwordService.hashPassword(input.password);
    const encryptedGamePasswordHash = encryptPendingGamePasswordHash(
      createGamePasswordHash(input.password)
    );

    try {
      const user = await prisma.$transaction(async (tx) => {
        await releaseExpiredReservation(tx, input.gameLogin);
        const createdUser = await tx.user.create({
          data: {
            name: input.gameLogin,
            email: input.email,
            emailNormalized: input.email,
            passwordHash,
            role: "USER",
            status: "pending_verification",
            emailVerifiedAt: null,
            termsAcceptedAt: input.termsAcceptedAt
          }
        });
        await tx.pendingGameAccount.create({
          data: {
            userId: createdUser.id,
            gameLogin: input.gameLogin,
            encryptedPasswordHash: encryptedGamePasswordHash
          }
        });
        if (input.invitation && input.invitation.inviterUserId !== createdUser.id) {
          await tx.invitation.create({
            data: {
              invitationCodeId: input.invitation.invitationCodeId,
              inviterUserId: input.invitation.inviterUserId,
              invitedUserId: createdUser.id
            }
          });
        }
        return createdUser;
      });

      await this.audit(user.id, input.gameLogin, "REGISTER", true, input.requestInfo, undefined, {
        activation: "pending_email_verification"
      });
      return user;
    } catch (error) {
      await this.audit(null, input.gameLogin, "REGISTER", false, input.requestInfo, "creation_failed");
      throw error;
    }
  }

  async renewPendingRegistration(user: User, gameLogin: string, password: string) {
    return prisma.$transaction(async (tx) => {
      await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${user.id}))`;
      const current = await tx.user.findUnique({ where: { id: user.id } });
      if (!current || current.passwordHash !== user.passwordHash || current.emailVerifiedAt
          || current.status !== "pending_verification") {
        throw new AppError(409, "CONFLICT", "Nao foi possivel retomar o cadastro.");
      }
      await releaseExpiredReservation(tx, gameLogin);
      const pending = await tx.pendingGameAccount.findUnique({ where: { gameLogin } });
      if (pending && pending.userId !== user.id) {
        throw new AppError(409, "GAME_LOGIN_PENDING", "Nao foi possivel criar a conta.");
      }
      const data = { gameLogin, encryptedPasswordHash: encryptPendingGamePasswordHash(createGamePasswordHash(password)), createdAt: new Date() };
      await tx.pendingGameAccount.upsert({ where: { userId: user.id }, create: { userId: user.id, ...data }, update: data });
      await tx.user.update({ where: { id: user.id }, data: { name: gameLogin } });
      await tx.emailVerificationToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: new Date() } });
    });
  }

  // Whether an unverified user's registration can still be activated by an
  // e-mail code. "missing"/"expired" means the temporary game hash is gone and
  // only a new registration submit (same e-mail, login and password) can
  // recreate it through renewPendingRegistration.
  async getPendingRegistrationState(userId: string, now = Date.now()): Promise<PendingRegistrationState> {
    const [link, pending] = await Promise.all([
      prisma.gameAccount.findFirst({ where: { userId, status: "linked" }, select: { id: true } }),
      prisma.pendingGameAccount.findUnique({ where: { userId }, select: { createdAt: true } })
    ]);
    if (link) return "linked";
    if (!pending) return "missing";
    return pendingRegistrationExpired(pending, now) ? "expired" : "usable";
  }

  async activatePendingGameAccount(input: {
    userId: string;
    verificationTokenId: string;
    requestInfo: PasswordSynchronizationRequestInfo;
  }) {
    if (!env.GAME_ACCOUNT_CREATION_ENABLED) {
      throw new AppError(503, "PASSWORD_SYNC_FAILED", "A criacao de conta do jogo esta indisponivel.");
    }

    let createdGameAccount: GameAccountIdentity | null = null;
    let gameLogin: string | null = null;

    try {
      const result = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.userId}))`;
        const now = new Date();
        const token = await tx.emailVerificationToken.findFirst({
          where: {
            id: input.verificationTokenId,
            userId: input.userId,
            usedAt: null,
            expiresAt: { gt: now }
          },
          include: { user: true }
        });
        if (!token || token.user.status === "suspended" || token.user.status === "deleted") {
          throw new AppError(400, "INVALID_OR_EXPIRED_TOKEN", "Token invalido ou expirado.");
        }

        const existingLink = await tx.gameAccount.findFirst({
          where: { userId: input.userId, status: "linked" }
        });
        const pending = await tx.pendingGameAccount.findUnique({ where: { userId: input.userId } });

        if (!existingLink) {
          if (!pending) {
            throw new RegistrationReservationExpiredError("Reserva expirada. Cadastre-se novamente para reservar um login.");
          }
          await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${"registration:" + pending.gameLogin}))`;
          if (pendingRegistrationExpired(pending)) {
            throw new RegistrationReservationExpiredError("Cadastro expirado. Cadastre-se novamente para reservar um login.");
          }
          // Re-read after the name lock: another registration may have reclaimed it.
          const reservation = await tx.pendingGameAccount.findUnique({ where: { userId: input.userId } });
          if (!reservation || reservation.gameLogin !== pending.gameLogin) {
            throw new RegistrationReservationExpiredError("Cadastro expirado. Cadastre-se novamente.");
          }
          gameLogin = pending.gameLogin;
          createdGameAccount = await gameAccountService.createAccount({
            gameLogin: pending.gameLogin,
            passwordHash: decryptPendingGamePasswordHash(pending.encryptedPasswordHash)
          });
          await tx.gameAccount.create({
            data: {
              userId: input.userId,
              gameLogin: createdGameAccount.gameLogin,
              gameAccountId: createdGameAccount.gameAccountId,
              status: "linked",
              linkedAt: now,
              verifiedAt: now
            }
          });
        } else {
          gameLogin = existingLink.gameLogin;
        }

        if (pending) {
          await tx.pendingGameAccount.delete({ where: { userId: input.userId } });
        }
        await tx.emailVerificationToken.update({
          where: { id: input.verificationTokenId },
          data: { usedAt: now }
        });
        const user = await tx.user.update({
          where: { id: input.userId },
          data: {
            emailVerifiedAt: now,
            status: token.user.status === "pending_verification" ? "active" : token.user.status
          }
        });
        return { user, gameLogin };
      }, { timeout: 30_000 });

      await this.audit(input.userId, result.gameLogin, "REGISTER", true, input.requestInfo, undefined, {
        activation: "email_verified"
      });
      return result.user;
    } catch (error) {
      if (createdGameAccount) {
        try {
          await gameAccountService.deleteCreatedAccount(createdGameAccount);
        } catch {
          await this.audit(input.userId, gameLogin, "REGISTER", false, input.requestInfo, "compensation_failed");
          throw new AppError(503, "PASSWORD_SYNC_FAILED", "Falha critica ao ativar a conta do jogo.");
        }
      }
      if (error instanceof RegistrationReservationExpiredError) {
        // The token was valid but can never complete: burn every outstanding
        // code/link so the user is not led to retry it. History is kept.
        await prisma.emailVerificationToken.updateMany({
          where: { userId: input.userId, usedAt: null },
          data: { usedAt: new Date() }
        });
      }
      await this.audit(
        input.userId,
        gameLogin,
        "REGISTER",
        false,
        input.requestInfo,
        error instanceof RegistrationReservationExpiredError
          ? error.reason
          : error instanceof AppError ? error.code : "activation_failed"
      );
      throw error;
    }
  }

  async synchronize(input: {
    userId: string;
    newPassword: string;
    source: Exclude<PasswordSynchronizationSource, "REGISTER">;
    requestInfo: PasswordSynchronizationRequestInfo;
    currentPassword?: string;
    siteMutation?: SiteMutation;
  }) {
    gfCompatiblePasswordSchema.parse(input.newPassword);
    const newSiteHash = await passwordService.hashPassword(input.newPassword);
    const newGameHash = createGamePasswordHash(input.newPassword);
    let resolvedGameLogin: string | null = null;

    try {
      // Keep the serialization lock until the inner COMMIT and any compensation finish.
      const result = await prisma.$transaction(async (lockTx) => {
        await lockTx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.userId}))`;
        let changedSnapshot: Awaited<ReturnType<typeof gameAccountService.getPasswordSnapshot>> | null = null;
        let committedResult: { gameLogin: string; revokedSessions: number } | undefined;
        try {
          return await prisma.$transaction(async (tx) => {
            const user = await tx.user.findUnique({ where: { id: input.userId } });
            if (!user) throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");

            if (input.currentPassword !== undefined) {
              const matches = await passwordService.verifyPassword(user.passwordHash, input.currentPassword);
              if (!matches) {
                throw new AppError(400, "CURRENT_PASSWORD_INVALID", "A senha atual esta incorreta.");
              }
              if (await passwordService.verifyPassword(user.passwordHash, input.newPassword)) {
                throw new AppError(400, "BAD_REQUEST", "A nova senha deve ser diferente da senha atual.");
              }
            }

            const link = await tx.gameAccount.findFirst({
              where: { userId: input.userId, status: "linked" },
              select: { gameLogin: true, gameAccountId: true }
            });
            if (!link?.gameAccountId) {
              const pending = await tx.pendingGameAccount.findUnique({ where: { userId: input.userId } });
              if (user.emailVerifiedAt || user.status !== "pending_verification") {
                throw new AppError(409, "GAME_ACCOUNT_NOT_LINKED", "A conta do site nao esta vinculada ao jogo.");
              }

              const now = new Date();
              if (pending) await tx.pendingGameAccount.update({
                where: { userId: input.userId },
                data: { encryptedPasswordHash: encryptPendingGamePasswordHash(newGameHash) }
              });
              await tx.user.update({
                where: { id: input.userId },
                data: { passwordHash: newSiteHash, failedLoginCount: 0, lockedUntil: null }
              });
              let mutationResult: { revokedSessions: number } | void;
              if (input.siteMutation) {
                mutationResult = await input.siteMutation(tx, { passwordHash: newSiteHash, now });
              } else {
                await tx.passwordResetToken.updateMany({
                  where: { userId: input.userId, usedAt: null },
                  data: { usedAt: now }
                });
                const revoked = await tx.session.updateMany({
                  where: { userId: input.userId, revokedAt: null },
                  data: { revokedAt: now, revokedReason: "password_change" }
                });
                mutationResult = { revokedSessions: revoked.count };
              }
              resolvedGameLogin = pending?.gameLogin ?? user.name;
              return {
                gameLogin: resolvedGameLogin,
                revokedSessions: mutationResult?.revokedSessions ?? 0
              };
            }
            resolvedGameLogin = link.gameLogin;

            const snapshot = await gameAccountService.getPasswordSnapshot({
              gameLogin: link.gameLogin,
              gameAccountId: link.gameAccountId
            });
            if (snapshot.gameAccountId !== link.gameAccountId) {
              await tx.gameAccount.updateMany({
                where: { userId: input.userId, gameLogin: link.gameLogin },
                data: { gameAccountId: snapshot.gameAccountId }
              });
            }
            const now = new Date();

            // Capture before writing: an ambiguous game write is also reconciled by CAS.
            changedSnapshot = snapshot;
            await gameAccountService.updatePasswordHash(snapshot, newGameHash);
            await tx.user.update({
              where: { id: input.userId },
              data: { passwordHash: newSiteHash, failedLoginCount: 0, lockedUntil: null }
            });
            let mutationResult: { revokedSessions: number } | void;
            if (input.siteMutation) {
              mutationResult = await input.siteMutation(tx, { passwordHash: newSiteHash, now });
            } else {
              await tx.passwordResetToken.updateMany({
                where: { userId: input.userId, usedAt: null }, data: { usedAt: now }
              });
              const revoked = await tx.session.updateMany({
                where: { userId: input.userId, revokedAt: null },
                data: { revokedAt: now, revokedReason: "password_change" }
              });
              mutationResult = { revokedSessions: revoked.count };
            }
            committedResult = { gameLogin: link.gameLogin, revokedSessions: mutationResult?.revokedSessions ?? 0 };
            return committedResult;
          }, { timeout: 30_000 });
        } catch (error) {
          if (changedSnapshot) {
            // A lost COMMIT acknowledgement must not revert a committed site password.
            const persisted = await lockTx.user.findUnique({ where: { id: input.userId } });
            if (persisted?.passwordHash === newSiteHash && committedResult) return committedResult;
            try {
              await gameAccountService.restorePasswordHashes(changedSnapshot, newGameHash);
            } catch (restoreError) {
              // Site revertido, jogo nao: a senha do jogo ficou com o hash novo e ninguem a
              // conhece. Erro proprio para o chamador tratar como incidente critico.
              console.error("[password-sync] game password rollback failed", {
                userId: input.userId,
                source: input.source,
                siteError: error instanceof Error ? error.message : "unknown",
                restoreError: restoreError instanceof Error ? restoreError.message : "unknown"
              });
              throw new AppError(
                500,
                "PASSWORD_ROLLBACK_FAILED",
                "A senha do jogo foi alterada e nao pode ser restaurada. A conta precisa de acao manual."
              );
            }
          }
          throw error;
        }
      }, { timeout: 60_000 });

      await this.audit(input.userId, result.gameLogin, input.source, true, input.requestInfo, undefined, {
        revokedSessions: result.revokedSessions
      });
      return result;
    } catch (error) {
      await this.audit(
        input.userId,
        resolvedGameLogin,
        input.source,
        false,
        input.requestInfo,
        error instanceof AppError ? error.code : "unexpected_error"
      );
      if (error instanceof AppError) throw error;
      throw new AppError(503, "PASSWORD_SYNC_FAILED", "Nao foi possivel sincronizar a senha.");
    }
  }

  private audit(
    userId: string | null,
    gameLogin: string | null,
    source: PasswordSynchronizationSource,
    success: boolean,
    requestInfo: PasswordSynchronizationRequestInfo,
    reason?: string,
    extra?: Record<string, unknown>
  ) {
    return securityEventsService.record({
      userId,
      eventType: success ? "PASSWORD_SYNC_SUCCEEDED" : "PASSWORD_SYNC_FAILED",
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      metadata: {
        source,
        gameLogin,
        requestId: requestInfo.requestId ?? null,
        reason: reason ?? null,
        ...extra
      }
    });
  }
}

export const passwordSynchronizationService = new PasswordSynchronizationService();
