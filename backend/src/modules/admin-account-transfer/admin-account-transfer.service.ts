import { randomInt } from "node:crypto";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { DISPOSABLE_EMAIL_DOMAINS } from "../../config/disposable-email-domains.js";
import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { normalizeEmail } from "../../utils/normalize-email.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { emailService } from "../email/email.service.js";
import { DISCORD_UNLINK_DATA } from "../integrations/discord.service.js";
import { manualRewardPurchaseService } from "../rewards/manual-reward-purchase.service.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
import { securityEventsService } from "../security/security-events.service.js";

type RequestInfo = {
  requestId?: string;
  ip?: string;
  userAgent?: string;
};

export const RECENT_TRANSFER_WARNING_DAYS = 7;
const DAY_MS = 24 * 60 * 60 * 1000;
const PASSWORD_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789";

// Texto de uma linha, sem caracteres de controle/bidi invisiveis.
const UNSAFE_TEXT_CHARS = /[\p{Cc}\p{Cs}\u2028\u2029\u202A-\u202E\u2066-\u2069]/u;
const safeLine = (max: number) => z.string().trim().min(1).max(max).refine((value) => !UNSAFE_TEXT_CHARS.test(value));

export const accountTransferBodySchema = z.object({
  userId: z.uuid(),
  newEmail: z.string().trim().min(3).max(254),
  newEmailConfirmation: z.string().trim().min(3).max(254),
  ticket: safeLine(300),
  note: z.string().trim().max(1000).refine((value) => !/[\p{Cs}\u202A-\u202E\u2066-\u2069]/u.test(value)).optional(),
  confirmed: z.literal(true)
}).strict();

export const resendResetLinkSchema = z.object({ userId: z.uuid() }).strict();

// Senha aleatoria que ninguem conhece: invalida a senha do dono antigo no site e no
// jogo ate o novo dono definir a dele pelo link de redefinicao.
function generateThrowawayPassword() {
  let body = "";
  for (let index = 0; index < 15; index += 1) body += PASSWORD_ALPHABET[randomInt(PASSWORD_ALPHABET.length)];
  return `Aa1${body}`;
}

// Contas ADMIN e emissores de API key nunca mudam de dono por esta tela: a troca
// de e-mail + link de reset permitiria a um admin assumir a conta de outro.
export function isProtectedTransferTarget(user: { id: string; role: string }) {
  return user.role === "ADMIN" || env.ADMIN_API_KEY_ISSUER_USER_IDS.includes(user.id);
}

function targetIsAdminError() {
  // Mensagem generica: o motivo real (TARGET_IS_ADMIN) fica so no security event.
  return new AppError(403, "FORBIDDEN", "Esta conta nao pode ser transferida.");
}

function emailInUseError() {
  return new AppError(409, "EMAIL_ALREADY_EXISTS", "Este e-mail já está em uso por outra conta.");
}

export class AdminAccountTransferService {
  async findAccount(search: string) {
    const found = await manualRewardPurchaseService.findUser(search);
    const [user, transfers] = await Promise.all([
      prisma.user.findUniqueOrThrow({
        where: { id: found.userId },
        select: { discordUserId: true, discordUsername: true, discordGlobalName: true, discordLinkedAt: true }
      }),
      prisma.accountOwnershipTransfer.findMany({
        where: { userId: found.userId },
        orderBy: { createdAt: "desc" },
        take: 50,
        select: {
          id: true, oldEmail: true, newEmail: true, ticket: true, note: true, createdAt: true,
          admin: { select: { id: true, name: true, email: true } }
        }
      })
    ]);
    const lastTransferAt = transfers[0]?.createdAt ?? null;

    return {
      userId: found.userId,
      name: found.name,
      email: found.email,
      status: found.status,
      gameLogin: found.gameLogin,
      discord: user.discordUserId
        ? {
            id: user.discordUserId,
            username: user.discordUsername,
            globalName: user.discordGlobalName,
            linkedAt: user.discordLinkedAt
          }
        : null,
      transferred: transfers.length > 0,
      lastTransferAt,
      recentTransferWarning: Boolean(lastTransferAt && Date.now() - lastTransferAt.getTime() < RECENT_TRANSFER_WARNING_DAYS * DAY_MS),
      transfers
    };
  }

  async transfer(input: unknown, adminId: string, requestInfo: RequestInfo) {
    const body = accountTransferBodySchema.parse(input);
    const events = { ip: requestInfo.ip, userAgent: requestInfo.userAgent };
    const newEmail = normalizeEmail(body.newEmail);
    const recordFailure = (reason: string, extra: Record<string, unknown> = {}) =>
      securityEventsService.record({
        ...events,
        userId: body.userId,
        eventType: "ADMIN_EMAIL_CHANGE_FAILED",
        metadata: { adminId, newEmail, ticket: body.ticket, reason, ...extra }
      });

    if (newEmail !== normalizeEmail(body.newEmailConfirmation)) {
      throw new AppError(400, "EMAIL_CONFIRMATION_MISMATCH", "Os dois e-mails digitados são diferentes.");
    }

    const target = await prisma.user.findUnique({ where: { id: body.userId } });
    if (!target) throw new AppError(404, "NOT_FOUND", "Jogador nao encontrado.");
    if (isProtectedTransferTarget(target)) {
      await recordFailure("TARGET_IS_ADMIN", { oldEmail: target.email });
      throw targetIsAdminError();
    }

    if (newEmail === target.emailNormalized) {
      throw new AppError(400, "EMAIL_CHANGE_SAME_EMAIL", "O novo e-mail é igual ao e-mail atual da conta.");
    }
    const emailDomain = newEmail.split("@")[1];
    if (emailDomain && DISPOSABLE_EMAIL_DOMAINS.has(emailDomain)) {
      throw new AppError(400, "INVALID_EMAIL", "Domínio de e-mail descartável não é permitido.");
    }
    if (await prisma.user.findUnique({ where: { emailNormalized: newEmail }, select: { id: true } })) {
      await recordFailure("EMAIL_IN_USE", { oldEmail: target.email });
      throw emailInUseError();
    }

    let applied: { oldEmail: string; discordUserId: string | null; transferId: string; resetToken: string } | undefined;
    try {
      // A troca roda dentro da sincronizacao de senha: o site (e-mail, Discord, sessoes,
      // historico, senha aleatoria) e confirmado numa unica transacao, e a senha do jogo
      // e trocada junto, com compensacao se o COMMIT do site falhar.
      await passwordSynchronizationService.synchronize({
        userId: body.userId,
        newPassword: generateThrowawayPassword(),
        source: "ADMIN_TRANSFER",
        requestInfo,
        siteMutation: async (tx, { now }) => {
          const user = await tx.user.findUniqueOrThrow({ where: { id: body.userId } });
          if (isProtectedTransferTarget(user)) throw targetIsAdminError();
          if (user.emailNormalized === newEmail) {
            throw new AppError(400, "EMAIL_CHANGE_SAME_EMAIL", "O novo e-mail é igual ao e-mail atual da conta.");
          }
          // Outra conta pode ter usado o endereco entre a checagem e a transacao.
          const taken = await tx.user.findUnique({ where: { emailNormalized: newEmail }, select: { id: true } });
          if (taken) throw emailInUseError();

          await tx.user.update({
            where: { id: user.id },
            data: { email: newEmail, emailNormalized: newEmail, ...DISCORD_UNLINK_DATA }
          });
          const revoked = await tx.session.updateMany({
            where: { userId: user.id, revokedAt: null },
            data: { revokedAt: now, revokedReason: "account_transferred" }
          });
          // Links pendentes do dono antigo deixam de valer; o link do novo dono nasce na
          // mesma transacao (fluxo de redefinicao do site: link antigo = "substituido").
          const resetToken = await authService.issuePasswordResetToken(tx, user.id, requestInfo, now);
          await tx.emailVerificationToken.updateMany({ where: { userId: user.id, usedAt: null }, data: { usedAt: now } });
          const transfer = await tx.accountOwnershipTransfer.create({
            data: { userId: user.id, oldEmail: user.email, newEmail, adminId, ticket: body.ticket, note: body.note || null },
            select: { id: true }
          });
          applied = { oldEmail: user.email, discordUserId: user.discordUserId, transferId: transfer.id, resetToken };
          return { revokedSessions: revoked.count };
        }
      });
    } catch (error) {
      if (error instanceof AppError && error.code === "PASSWORD_ROLLBACK_FAILED") {
        await this.recordRollbackFailure(body.userId, adminId, target.email, newEmail, body.ticket, requestInfo);
        throw new AppError(
          500,
          "PASSWORD_ROLLBACK_FAILED",
          "A troca de e-mail NÃO foi aplicada, mas a senha do jogo desta conta foi alterada e não pôde ser restaurada. " +
            "A conta precisa de ação manual: o jogador não consegue entrar no jogo até a senha ser corrigida. " +
            "O incidente foi registrado como crítico."
        );
      }
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") {
        await recordFailure("EMAIL_IN_USE", { oldEmail: target.email });
        throw emailInUseError();
      }
      await recordFailure(error instanceof AppError ? error.code : "UNEXPECTED", { oldEmail: target.email });
      throw error;
    }
    if (!applied) throw new Error("account transfer finished without applying the site mutation");

    const metadata = { adminId, oldEmail: applied.oldEmail, newEmail, ticket: body.ticket, transferId: applied.transferId };
    await securityEventsService.record({ ...events, userId: body.userId, eventType: "ADMIN_EMAIL_CHANGED", metadata });
    if (applied.discordUserId) {
      await securityEventsService.record({
        ...events,
        userId: body.userId,
        eventType: "DISCORD_UNLINKED_BY_EMAIL_CHANGE",
        metadata: { ...metadata, discordUserId: applied.discordUserId, reason: "ADMIN_EMAIL_CHANGE" }
      });
    }
    await prisma.adminAuditLog.create({
      data: {
        adminId,
        action: "ACCOUNT_EMAIL_TRANSFERRED",
        targetType: "user",
        targetId: body.userId,
        metadata: { ...metadata, discordUnlinked: Boolean(applied.discordUserId) },
        ip: requestInfo.ip ?? null,
        userAgent: requestInfo.userAgent ?? null
      }
    });

    // Pos-transacao: falha de envio nao desfaz a troca, mas fica registrada e visivel.
    const resetLinkSent = await this.trySend("RESET_LINK", body.userId, metadata, () =>
      authService.sendPasswordResetLink({ id: body.userId, email: newEmail }, requestInfo, applied!.resetToken));
    const oldEmailNotified = await this.trySend("OLD_EMAIL_NOTICE", body.userId, metadata, () =>
      emailService.sendEmailChangedNotice({ email: applied!.oldEmail, discordDisconnected: Boolean(applied!.discordUserId) }));

    return {
      success: true,
      email: newEmail,
      discordUnlinked: Boolean(applied.discordUserId),
      resetLinkSent,
      oldEmailNotified,
      message: "E-mail da conta alterado."
    };
  }

  // Reenvio pela equipe: cria um novo token (o anterior e invalidado em
  // createPasswordResetToken) e manda ao e-mail atual da conta transferida.
  async resendPasswordResetLink(input: unknown, adminId: string, requestInfo: RequestInfo) {
    const { userId } = resendResetLinkSchema.parse(input);
    const user = await prisma.user.findUnique({ where: { id: userId }, select: { id: true, email: true } });
    if (!user) throw new AppError(404, "NOT_FOUND", "Jogador nao encontrado.");
    if (!(await prisma.accountOwnershipTransfer.findFirst({ where: { userId }, select: { id: true } }))) {
      throw new AppError(409, "CONFLICT", "Esta conta não tem transferência registrada.");
    }

    const metadata = { adminId, email: user.email };
    try {
      await authService.sendPasswordResetLink(user, requestInfo);
    } catch (error) {
      await securityEventsService.record({
        userId,
        ip: requestInfo.ip,
        userAgent: requestInfo.userAgent,
        eventType: "ADMIN_EMAIL_CHANGE_NOTIFY_FAILED",
        metadata: { ...metadata, kind: "RESET_LINK_RESEND", error: error instanceof Error ? error.message.slice(0, 200) : "unknown" }
      });
      throw error;
    }
    await securityEventsService.record({
      userId,
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      eventType: "ADMIN_PASSWORD_RESET_LINK_RESENT",
      metadata
    });
    await prisma.adminAuditLog.create({
      data: {
        adminId,
        action: "ACCOUNT_PASSWORD_RESET_LINK_RESENT",
        targetType: "user",
        targetId: userId,
        metadata,
        ip: requestInfo.ip ?? null,
        userAgent: requestInfo.userAgent ?? null
      }
    });
    return { success: true, email: user.email, message: "Novo link de redefinição enviado. O link anterior deixou de valer." };
  }

  private async recordRollbackFailure(
    userId: string,
    adminId: string,
    oldEmail: string,
    newEmail: string,
    ticket: string,
    requestInfo: RequestInfo
  ) {
    const gameAccount = await prisma.gameAccount.findFirst({
      where: { userId, status: "linked" },
      select: { gameLogin: true, gameAccountId: true }
    });
    const metadata = {
      severity: "critical",
      adminId,
      oldEmail,
      newEmail,
      ticket,
      gameLogin: gameAccount?.gameLogin ?? null,
      gameAccountId: gameAccount?.gameAccountId ?? null,
      action: "Site revertido; senha do jogo ficou alterada. Corrigir manualmente a senha no jogo."
    };
    await securityEventsService.record({
      userId,
      ip: requestInfo.ip,
      userAgent: requestInfo.userAgent,
      eventType: "ADMIN_EMAIL_CHANGE_ROLLBACK_FAILED",
      metadata
    });
    await prisma.adminAuditLog.create({
      data: {
        adminId,
        action: "ACCOUNT_EMAIL_TRANSFER_ROLLBACK_FAILED",
        targetType: "user",
        targetId: userId,
        metadata,
        ip: requestInfo.ip ?? null,
        userAgent: requestInfo.userAgent ?? null
      }
    });
  }

  private async trySend(kind: string, userId: string, metadata: Record<string, unknown>, send: () => Promise<unknown>) {
    try {
      await send();
      return true;
    } catch (error) {
      await securityEventsService.record({
        userId,
        eventType: "ADMIN_EMAIL_CHANGE_NOTIFY_FAILED",
        metadata: { ...metadata, kind, error: error instanceof Error ? error.message.slice(0, 200) : "unknown" }
      });
      return false;
    }
  }
}

export const adminAccountTransferService = new AdminAccountTransferService();
