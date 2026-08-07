import type { FastifyReply, FastifyRequest } from "fastify";

import {
  adminUnlinkDiscordBodySchema,
  adminUserDiscordLinkQuerySchema
} from "../admin/admin.schemas.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { usersService } from "../users/users.service.js";
import { discordIntegrationService } from "./discord.service.js";

function getRequestInfo(request: FastifyRequest): AuditRequestInfo {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    requestId: request.id
  };
}

// GET /admin/users/discord-link
// Consulta, apenas leitura, do vinculo Discord de um usuario do site, resolvido por
// email (mesmo identificador usado nas demais telas admin). 404 se o email nao
// corresponder a nenhum usuario; se o usuario existir mas nao tiver Discord vinculado,
// retorna 200 com linked:false (nao e um erro) — usada pela ferramenta desktop para
// decidir se o botao de desvincular deve ser habilitado.
export async function getAdminDiscordLinkController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const query = adminUserDiscordLinkQuerySchema.parse(request.query ?? {});
  const user = await usersService.findByEmail(query.email);

  if (!user) {
    throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");
  }

  const status = await discordIntegrationService.getStatus(user.id);

  reply.send({
    email: query.email,
    ...status
  });
}

// POST /admin/users/discord-link/unlink
// Desvinculo administrativo do Discord de um usuario do site, resolvido por email.
// Reutiliza a MESMA logica de desconexao do fluxo self-service
// (DiscordIntegrationService.disconnect) — sem duplicar regra. Sem confirmationCode
// (decisao explicita: acao de baixo risco). 404 se o email nao corresponder a nenhum
// usuario OU se o usuario nao tiver Discord vinculado. Auditado em sucesso E falha
// (PaymentAuditLog, actorType admin_future, eventType ADMIN_DISCORD_UNLINK).
export async function postAdminUnlinkDiscordController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = adminUnlinkDiscordBodySchema.parse(request.body ?? {});

  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);
  const metadata = { email: body.email };

  let resolvedUserId: string | null = null;
  let result: Awaited<ReturnType<typeof discordIntegrationService.disconnect>>;

  try {
    const user = await usersService.findByEmail(body.email);

    if (!user) {
      throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");
    }

    resolvedUserId = user.id;

    const status = await discordIntegrationService.getStatus(user.id);

    if (!status.linked) {
      throw new AppError(404, "NOT_FOUND", "Usuario nao possui Discord vinculado.");
    }

    result = await discordIntegrationService.disconnect(user.id);
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_DISCORD_UNLINK",
      entityType: "user_discord_link",
      userId: resolvedUserId,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao desvincular Discord.",
      metadata
    });
    throw error;
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId,
    eventType: "ADMIN_DISCORD_UNLINK",
    entityType: "user_discord_link",
    userId: resolvedUserId,
    requestInfo,
    success: true,
    metadata
  });

  reply.send({
    ok: true,
    email: body.email,
    ...result
  });
}
