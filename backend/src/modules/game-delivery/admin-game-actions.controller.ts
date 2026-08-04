import type { FastifyReply, FastifyRequest } from "fastify";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import {
  adjustPrestigeBodySchema,
  banAccountBodySchema,
  creditApBodySchema,
  sendItemBodySchema
} from "../admin/admin.schemas.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { gfDatabaseService } from "./gf-database.service.js";
import { PRESTIGE_CATALOG, getPrestigeName } from "./prestige-catalog.js";

function getRequestInfo(request: FastifyRequest): AuditRequestInfo {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    requestId: request.id
  };
}

// POST /admin/game/credit-ap
// Recarga manual de AP numa conta do jogo (gf_ms). 404 se a conta nao existir. Auditado
// em sucesso E falha (PaymentAuditLog, actorType admin_future). Escrita direta, sem fila:
// se o GF estiver offline, o pool lanca 503 e o operador tenta de novo.
export async function postAdminCreditApController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = creditApBodySchema.parse(request.body ?? {});

  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);
  const metadata = { accountName: body.accountName, apAmount: body.apAmount };

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);

    if (!(await gfDatabaseService.accountExists(body.accountName))) {
      throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
    }

    await gfDatabaseService.creditAp({
      accountName: body.accountName,
      apAmount: body.apAmount
    });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_GAME_CREDIT_AP",
      entityType: "game_account",
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao creditar AP.",
      metadata
    });
    throw error;
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId,
    eventType: "ADMIN_GAME_CREDIT_AP",
    entityType: "game_account",
    requestInfo,
    success: true,
    metadata
  });

  reply.send({
    ok: true,
    accountName: body.accountName,
    apAmount: body.apAmount
  });
}

// POST /admin/game/send-item
// Envio manual de item via Itemmall (item_receivable em gf_ls). Sem allowlist de item.
// 404 se a conta nao existir. Auditado em sucesso E falha. Escrita direta, sem fila.
export async function postAdminSendItemController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = sendItemBodySchema.parse(request.body ?? {});

  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);
  const metadata = {
    accountName: body.accountName,
    itemId: body.itemId,
    quantity: body.quantity
  };

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);

    if (!(await gfDatabaseService.accountExists(body.accountName))) {
      throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
    }

    await gfDatabaseService.insertRewardBox({
      accountName: body.accountName,
      itemId: body.itemId,
      itemQuantity: body.quantity,
      point: 0
    });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_GAME_SEND_ITEM",
      entityType: "game_account",
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao enviar item.",
      metadata
    });
    throw error;
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId,
    eventType: "ADMIN_GAME_SEND_ITEM",
    entityType: "game_account",
    requestInfo,
    success: true,
    metadata
  });

  reply.send({
    ok: true,
    accountName: body.accountName,
    itemId: body.itemId,
    quantity: body.quantity
  });
}

// Niveis de autoridade em gf_ms.tb_user.byauthority relevantes para a moderacao.
const BYAUTHORITY_BANNED = 255;
const BYAUTHORITY_NORMAL = 0;
const BYAUTHORITY_GM = 5;

// POST /admin/game/ban
// Ban/unban de uma conta do jogo (gf_ms.tb_user.byauthority). action "ban" grava 255,
// "unban" grava 0. 404 se a conta nao existir. 409 se for uma conta GM (byauthority = 5)
// no caso de ban — protecao para nao banir staff por engano (bloqueio absoluto, sem
// override: nenhum caminho na Tool ou no backend permite banir uma conta GM). Auditado
// em sucesso E falha (PaymentAuditLog, actorType admin_future, eventType
// ADMIN_GAME_BAN/ADMIN_GAME_UNBAN), codigo de confirmacao dentro do bloco auditado.
// Escrita direta no gf_ms, sem fila.
export async function postAdminBanAccountController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = banAccountBodySchema.parse(request.body ?? {});

  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);
  const eventType = body.action === "ban" ? "ADMIN_GAME_BAN" : "ADMIN_GAME_UNBAN";
  const newByauthority = body.action === "ban" ? BYAUTHORITY_BANNED : BYAUTHORITY_NORMAL;

  let previousByauthority: number | null = null;

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);

    const authority = await gfDatabaseService.getAccountAuthority(body.accountName);

    if (!authority.exists) {
      throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
    }

    previousByauthority = authority.byauthority;

    if (body.action === "ban" && authority.byauthority === BYAUTHORITY_GM) {
      throw new AppError(
        409,
        "CONFLICT",
        "Nao e possivel banir uma conta GM atraves desta ferramenta - acao bloqueada por seguranca."
      );
    }

    await gfDatabaseService.setAccountAuthority(body.accountName, newByauthority);
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType,
      entityType: "game_account",
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao moderar conta.",
      metadata: {
        accountName: body.accountName,
        action: body.action,
        previousByauthority,
        newByauthority
      }
    });
    throw error;
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId,
    eventType,
    entityType: "game_account",
    requestInfo,
    success: true,
    metadata: {
      accountName: body.accountName,
      action: body.action,
      previousByauthority,
      newByauthority
    }
  });

  reply.send({
    ok: true,
    accountName: body.accountName,
    action: body.action,
    previousByauthority,
    newByauthority
  });
}

// GET /admin/game/prestige-types
// Catalogo de tipos de fama/prestigio (nome + id + categoria), fonte para a ferramenta
// desktop montar o dropdown sem duplicar a lista. Somente leitura, sem confirmationCode.
export async function getPrestigeTypesController(_request: FastifyRequest, reply: FastifyReply) {
  reply.send({ categories: PRESTIGE_CATALOG });
}

// POST /admin/game/adjust-prestige
// Ajuste manual de pontos de fama/prestigio de um PERSONAGEM (gf_gs.prestige). prestigeId
// e validado no schema (adjustPrestigeBodySchema) contra PRESTIGE_ID_SET, a whitelist
// derivada de PRESTIGE_CATALOG — qualquer id fora da lista conhecida e rejeitado antes de
// chegar aqui. Resolve o personagem por given_name (404 se nao existir), soma amount ao
// exp com piso em 0 (transacao FOR UPDATE, atomica). Auditado em sucesso E falha
// (PaymentAuditLog, actorType admin_future), codigo de confirmacao dentro do bloco
// auditado. Escrita direta no gf_gs, sem fila.
// Obs.: a mudanca so reflete no jogo apos o personagem relogar (dados carregados no login).
export async function postAdminAdjustPrestigeController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = adjustPrestigeBodySchema.parse(request.body ?? {});

  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);
  const metadata = {
    characterName: body.characterName,
    prestigeId: body.prestigeId,
    prestigeName: getPrestigeName(body.prestigeId),
    amount: body.amount
  };

  let previousExp = 0;
  let newExp = 0;

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);

    const playerId = await gfDatabaseService.resolvePlayerIdByCharacterName(body.characterName);

    if (playerId === null) {
      throw new AppError(404, "NOT_FOUND", "Personagem nao encontrado.");
    }

    const result = await gfDatabaseService.adjustPrestige({
      playerId,
      prestigeId: body.prestigeId,
      amount: body.amount
    });
    previousExp = result.previousExp;
    newExp = result.newExp;
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_GAME_ADJUST_PRESTIGE",
      entityType: "game_character",
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao ajustar prestige.",
      metadata
    });
    throw error;
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId,
    eventType: "ADMIN_GAME_ADJUST_PRESTIGE",
    entityType: "game_character",
    requestInfo,
    success: true,
    metadata: { ...metadata, previousExp, newExp }
  });

  reply.send({
    ok: true,
    characterName: body.characterName,
    prestigeId: body.prestigeId,
    prestigeName: getPrestigeName(body.prestigeId),
    previousExp,
    newExp,
    note: "A mudanca so reflete no jogo apos o personagem relogar."
  });
}
