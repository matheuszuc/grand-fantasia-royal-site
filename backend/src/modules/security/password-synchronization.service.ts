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

export type PasswordSynchronizationSource =
  | "SITE_CHANGE"
  | "SITE_RESET"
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
            throw new AppError(503, "PASSWORD_SYNC_FAILED", "Cadastro pendente inconsistente.");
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
      await this.audit(
        input.userId,
        gameLogin,
        "REGISTER",
        false,
        input.requestInfo,
        error instanceof AppError ? error.code : "activation_failed"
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
      const result = await prisma.$transaction(async (tx) => {
        await tx.$executeRaw`SELECT pg_advisory_xact_lock(hashtext(${input.userId}))`;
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
          if (!pending || user.emailVerifiedAt) {
            throw new AppError(409, "GAME_ACCOUNT_NOT_LINKED", "A conta do site nao esta vinculada ao jogo.");
          }

          const now = new Date();
          await tx.pendingGameAccount.update({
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
          resolvedGameLogin = pending.gameLogin;
          return {
            gameLogin: pending.gameLogin,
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

        const mutationResult = await runCompensatedUpdate({
          updateGame: () => gameAccountService.updatePasswordHash(snapshot, newGameHash),
          updateSite: async () => {
            await tx.user.update({
              where: { id: input.userId },
              data: { passwordHash: newSiteHash, failedLoginCount: 0, lockedUntil: null }
            });
            if (input.siteMutation) return input.siteMutation(tx, { passwordHash: newSiteHash, now });

            await tx.passwordResetToken.updateMany({
              where: { userId: input.userId, usedAt: null },
              data: { usedAt: now }
            });
            const revoked = await tx.session.updateMany({
              where: { userId: input.userId, revokedAt: null },
              data: { revokedAt: now, revokedReason: "password_change" }
            });
            return { revokedSessions: revoked.count };
          },
          compensateGame: () => gameAccountService.restorePasswordHashes(snapshot, newGameHash)
        });

        return {
          gameLogin: link.gameLogin,
          revokedSessions: mutationResult?.revokedSessions ?? 0
        };
      }, { timeout: 30_000 });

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
