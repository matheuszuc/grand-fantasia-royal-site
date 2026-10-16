import type { FastifyReply, FastifyRequest } from "fastify";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { passwordSynchronizationService } from "../security/password-synchronization.service.js";
import { passwordPolicyErrorMessage, validatePasswordPolicy } from "../security/password-policy.js";
import { assertResetConfirmationCode } from "./admin.controller.js";
import { lifeAdminPasswordResetBodySchema } from "./admin.schemas.js";

const AUDIT_ACTION = "LIFE_ADMIN_PASSWORD_RESET";

// Localiza o jogador pelo login do jogo (mid): primeiro o vinculo ativo em game_accounts,
// depois uma reserva de cadastro pendente. Mesma chave exata usada pelo cadastro.
async function findUserIdByGameLogin(gameLogin: string) {
  const link = await prisma.gameAccount.findFirst({
    where: { gameLogin, status: "linked" },
    select: { userId: true }
  });
  if (link) return link.userId;
  const pending = await prisma.pendingGameAccount.findUnique({
    where: { gameLogin },
    select: { userId: true }
  });
  return pending?.userId ?? null;
}

// POST /internal/life-admin/users/reset-password
// Redefine a senha do jogador no site e no GF DB via PasswordSynchronizationService
// (mesma sincronizacao/compensacao do reset self-service; revoga as sessoes ativas).
// Senha e confirmationCode NUNCA vao para auditoria, logs ou resposta. Auditado em
// sucesso e falha em admin_audit_logs (quem, alvo, motivo, horario); o servico tambem
// registra PASSWORD_SYNC_SUCCEEDED/FAILED em security_events com source ADMIN_RESET.
export async function postLifeAdminPasswordResetController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = lifeAdminPasswordResetBodySchema.parse(request.body ?? {});
  const reason = body.reason || "Solicitacao administrativa";
  const actor = request.adminActor;
  let targetUserId: string | null = null;

  const audit = (success: boolean, extra: Record<string, unknown>) =>
    prisma.adminAuditLog.create({
      data: {
        adminId: actor?.userId ?? null,
        action: AUDIT_ACTION,
        targetType: "user",
        targetId: targetUserId,
        ip: request.ip,
        userAgent: request.headers["user-agent"] ?? null,
        metadata: {
          gameLogin: body.gameLogin,
          reason,
          success,
          apiKeyId: actor?.apiKeyId ?? null,
          requestId: request.id,
          ...extra
        }
      }
    });

  try {
    assertResetConfirmationCode(body.confirmationCode);

    if (!validatePasswordPolicy(body.newPassword)) {
      throw new AppError(400, "PASSWORD_FORMAT_INVALID", passwordPolicyErrorMessage);
    }
    if (body.confirmPassword !== undefined && body.confirmPassword !== body.newPassword) {
      throw new AppError(400, "PASSWORD_CONFIRMATION_MISMATCH", "As senhas nao coincidem.");
    }

    targetUserId = await findUserIdByGameLogin(body.gameLogin);
    if (!targetUserId) {
      throw new AppError(404, "USER_NOT_FOUND", "Jogador nao encontrado.");
    }

    // Contas ADMIN nunca sao redefinidas por API key: o dono usa "Esqueci a senha".
    const target = await prisma.user.findUnique({ where: { id: targetUserId }, select: { role: true } });
    if (target?.role === "ADMIN") {
      throw new AppError(403, "TARGET_IS_ADMIN", "Contas de administrador nao podem ser alteradas por esta ferramenta.");
    }

    const result = await passwordSynchronizationService.synchronize({
      userId: targetUserId,
      newPassword: body.newPassword,
      source: "ADMIN_RESET",
      requestInfo: { ip: request.ip, userAgent: request.headers["user-agent"], requestId: request.id }
    });

    await audit(true, { revokedSessions: result.revokedSessions });

    reply.send({
      ok: true,
      gameLogin: result.gameLogin,
      revokedSessions: result.revokedSessions
    });
  } catch (error) {
    await audit(false, {
      errorCode: error instanceof AppError ? error.code : "unexpected_error"
    }).catch(() => {});
    throw error;
  }
}
