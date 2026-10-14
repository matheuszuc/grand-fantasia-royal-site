import type { FastifyReply, FastifyRequest } from "fastify";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import {
  assertHighValueConfirmationCode,
  assertResetConfirmationCode
} from "../admin/admin.controller.js";
import {
  ADMIN_AP_HIGH_VALUE_THRESHOLD,
  ADMIN_ITEM_HIGH_VALUE_THRESHOLD,
  adjustPrestigeBodySchema,
  adminGameReconciliationBodySchema,
  adminGameReconciliationParamsSchema,
  banAccountBodySchema,
  creditApBodySchema,
  sendItemBodySchema
} from "../admin/admin.schemas.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { getHeaderValue } from "../idempotency/idempotency.utils.js";
import { adminGameIdempotencyService } from "./admin-game-idempotency.service.js";
import { lockManualCreditAccount } from "../orders/manual-credit-guard.js";
import { gfDatabaseService } from "./gf-database.service.js";
import { PRESTIGE_CATALOG, getPrestigeName } from "./prestige-catalog.js";

function getRequestInfo(request: FastifyRequest): AuditRequestInfo {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    requestId: request.id
  };
}

function getExplicitIdempotencyKey(request: FastifyRequest, bodyKey?: string) {
  const headerKey = getHeaderValue(request.headers["idempotency-key"]);
  if (bodyKey && headerKey && bodyKey !== headerKey) {
    throw new AppError(400, "BAD_REQUEST", "Idempotency-Key divergente entre header e body.");
  }
  return bodyKey ?? headerKey;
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
  let resolvedIdempotencyKey: string | null = null;
  let claimedIdempotencyId: string | null = null;
  let externalWriteDispatched = false;

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);
    if (body.apAmount > ADMIN_AP_HIGH_VALUE_THRESHOLD) {
      assertHighValueConfirmationCode(body.highValueConfirmationCode);
    }

    if (!(await gfDatabaseService.accountExists(body.accountName))) {
      throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
    }

    const idempotency = await adminGameIdempotencyService.prepare({
      actorId,
      explicitKey: getExplicitIdempotencyKey(request, body.idempotencyKey),
      method: request.method,
      path: request.routeOptions.url ?? request.url,
      payload: metadata
    });
    resolvedIdempotencyKey = idempotency.key;

    if (idempotency.kind === "replay") {
      reply.status(idempotency.statusCode).send(idempotency.body);
      return;
    }

    claimedIdempotencyId = idempotency.id;
    const responseBody = {
      ok: true,
      accountName: body.accountName,
      apAmount: body.apAmount,
      idempotencyKey: idempotency.key
    };

    // Escrita no GF + auditoria de sucesso sob o lock da conta compartilhado com a
    // aprovacao de pedidos (manual-credit-guard): uma aprovacao concorrente espera e
    // entao enxerga esta auditoria, em vez de entregar um segundo CREDIT_AP.
    await prisma.$transaction(async (tx) => {
      await lockManualCreditAccount(tx, body.accountName);
      externalWriteDispatched = true;
      await gfDatabaseService.creditAp({
        accountName: body.accountName,
        apAmount: body.apAmount
      });
      await recordPaymentAudit(tx, {
        actorType: "admin_future",
        actorId,
        eventType: "ADMIN_GAME_CREDIT_AP",
        entityType: "game_account",
        idempotencyKey: idempotency.key,
        requestInfo,
        success: true,
        metadata
      });
    }, { maxWait: 10_000, timeout: 60_000 });
    await adminGameIdempotencyService.complete(idempotency.id, 200, responseBody);
    reply.send(responseBody);
  } catch (error) {
    if (externalWriteDispatched && claimedIdempotencyId) {
      await adminGameIdempotencyService
        .markUnknownExternalOutcome(claimedIdempotencyId, "Falha apos iniciar escrita de AP no GF.")
        .catch(() => undefined);
    } else if (claimedIdempotencyId) {
      // Falhou antes de escrever no GF (ex.: esperando o lock da conta): falha limpa.
      await adminGameIdempotencyService.releaseUndispatched(claimedIdempotencyId).catch(() => undefined);
    }
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_GAME_CREDIT_AP",
      entityType: "game_account",
      idempotencyKey: resolvedIdempotencyKey,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao creditar AP.",
      metadata
    });
    throw error;
  }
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
  let resolvedIdempotencyKey: string | null = null;
  let claimedIdempotencyId: string | null = null;
  let externalWriteDispatched = false;

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);
    if (body.quantity > ADMIN_ITEM_HIGH_VALUE_THRESHOLD) {
      assertHighValueConfirmationCode(body.highValueConfirmationCode);
    }

    if (!(await gfDatabaseService.accountExists(body.accountName))) {
      throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
    }

    const idempotency = await adminGameIdempotencyService.prepare({
      actorId,
      explicitKey: getExplicitIdempotencyKey(request, body.idempotencyKey),
      method: request.method,
      path: request.routeOptions.url ?? request.url,
      payload: metadata
    });
    resolvedIdempotencyKey = idempotency.key;

    if (idempotency.kind === "replay") {
      reply.status(idempotency.statusCode).send(idempotency.body);
      return;
    }

    claimedIdempotencyId = idempotency.id;
    externalWriteDispatched = true;
    await gfDatabaseService.insertRewardBox({
      accountName: body.accountName,
      itemId: body.itemId,
      itemQuantity: body.quantity,
      point: 0
    });

    const responseBody = {
      ok: true,
      accountName: body.accountName,
      itemId: body.itemId,
      quantity: body.quantity,
      idempotencyKey: idempotency.key
    };

    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_GAME_SEND_ITEM",
      entityType: "game_account",
      idempotencyKey: idempotency.key,
      requestInfo,
      success: true,
      metadata
    });
    await adminGameIdempotencyService.complete(idempotency.id, 200, responseBody);
    reply.send(responseBody);
  } catch (error) {
    if (externalWriteDispatched && claimedIdempotencyId) {
      await adminGameIdempotencyService
        .markUnknownExternalOutcome(claimedIdempotencyId, "Falha apos iniciar envio de item no GF.")
        .catch(() => undefined);
    }
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_GAME_SEND_ITEM",
      entityType: "game_account",
      idempotencyKey: resolvedIdempotencyKey,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao enviar item.",
      metadata
    });
    throw error;
  }
}

export async function getAdminGameReconciliationController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const items = await adminGameIdempotencyService.listUnknownExternalOutcomes();
  reply.send({ items });
}

export async function postAdminGameReconciliationController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const { id } = adminGameReconciliationParamsSchema.parse(request.params ?? {});
  const body = adminGameReconciliationBodySchema.parse(request.body ?? {});
  assertResetConfirmationCode(body.confirmationCode);
  const result = await adminGameIdempotencyService.reconcile(id, body.decision);
  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId: request.adminActor?.userId ?? null,
    eventType: "ADMIN_GAME_RECONCILED",
    entityType: "idempotency_key",
    entityId: id,
    requestInfo: getRequestInfo(request),
    success: true,
    metadata: { decision: body.decision }
  });
  reply.send({ ok: true, ...result });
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
  let resolvedIdempotencyKey: string | null = null;

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);

    const playerId = await gfDatabaseService.resolvePlayerIdByCharacterName(body.characterName);

    if (playerId === null) {
      throw new AppError(404, "NOT_FOUND", "Personagem nao encontrado.");
    }

    const idempotency = await adminGameIdempotencyService.prepare({
      actorId,
      explicitKey: getExplicitIdempotencyKey(request, body.idempotencyKey),
      method: request.method,
      path: request.routeOptions.url ?? request.url,
      payload: metadata
    });
    resolvedIdempotencyKey = idempotency.key;

    if (idempotency.kind === "replay") {
      reply.status(idempotency.statusCode).send(idempotency.body);
      return;
    }

    const result = await gfDatabaseService.adjustPrestige({
      playerId,
      prestigeId: body.prestigeId,
      amount: body.amount
    });
    previousExp = result.previousExp;
    newExp = result.newExp;

    const responseBody = {
      ok: true,
      characterName: body.characterName,
      prestigeId: body.prestigeId,
      prestigeName: getPrestigeName(body.prestigeId),
      previousExp,
      newExp,
      note: "A mudanca so reflete no jogo apos o personagem relogar.",
      idempotencyKey: idempotency.key
    };

    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_GAME_ADJUST_PRESTIGE",
      entityType: "game_character",
      idempotencyKey: idempotency.key,
      requestInfo,
      success: true,
      metadata: { ...metadata, previousExp, newExp }
    });
    await adminGameIdempotencyService.complete(idempotency.id, 200, responseBody);
    reply.send(responseBody);
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_GAME_ADJUST_PRESTIGE",
      entityType: "game_character",
      idempotencyKey: resolvedIdempotencyKey,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao ajustar prestige.",
      metadata
    });
    throw error;
  }
}
