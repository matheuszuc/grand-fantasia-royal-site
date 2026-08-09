import type { FastifyReply, FastifyRequest } from "fastify";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import {
  activeRewardUsersQuerySchema,
  deleteTierItemBodySchema,
  grantRewardTierBodySchema,
  replaceRewardScaleConfigBodySchema,
  resetRewardScaleBodySchema,
  resetRewardScaleUserBodySchema,
  setRewardProgressBodySchema,
  tierItemsQuerySchema,
  upsertTierItemBodySchema
} from "../admin/admin.schemas.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { userRewardCycleService } from "./reward-cycle.service.js";

function getRequestInfo(request: FastifyRequest): AuditRequestInfo {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    requestId: request.id
  };
}

export async function getAdminRewardScaleConfigController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  const config = await userRewardCycleService.getAdminRewardScaleConfig();

  reply.send(config);
}

export async function getAdminActiveRewardUsersController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const query = activeRewardUsersQuerySchema.parse(request.query ?? {});
  const result = await userRewardCycleService.getAdminActiveRewardUsers(query);

  reply.send(result);
}

// GET /admin/rewards/tier-items?tierCode=rank_1
// Lista os itens de preview (site) configurados para um rank. Retorna array vazio
// se nenhum item foi configurado ainda (nao e um erro) — usada pela ferramenta
// externa para exibir a lista atual antes de adicionar/remover itens.
export async function getAdminTierItemsController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const query = tierItemsQuerySchema.parse(request.query ?? {});
  const result = await userRewardCycleService.listTierItems(query.tierCode);

  reply.send(result);
}

// POST /admin/rewards/tier-items
// Cria (sem id) ou atualiza (com id) UM item de preview de um rank — diferente da
// rota cookie-based /admin/rewards/tiers/items, que substitui a lista inteira.
// Auditado em sucesso E falha (PaymentAuditLog, actorType admin_future).
export async function postAdminUpsertTierItemController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = upsertTierItemBodySchema.parse(request.body ?? {});
  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);
  const metadata = {
    tierCode: body.tierCode,
    itemId: body.id ?? null,
    gameItemId: body.gameItemId,
    quantity: body.quantity,
    displayOrder: body.displayOrder
  };

  try {
    assertResetConfirmationCode(body.confirmationCode);

    const result = await userRewardCycleService.upsertTierItem({
      tierCode: body.tierCode,
      id: body.id,
      itemName: body.itemName,
      itemDescription: body.itemDescription,
      gameItemId: body.gameItemId,
      quantity: body.quantity,
      displayOrder: body.displayOrder
    });

    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_TIER_ITEM_UPSERTED",
      entityType: "reward_tier_item",
      userId: null,
      requestInfo,
      success: true,
      metadata
    });

    reply.send({ ok: true, ...result });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_TIER_ITEM_UPSERTED",
      entityType: "reward_tier_item",
      userId: null,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao salvar item do rank.",
      metadata
    });
    throw error;
  }
}

// POST /admin/rewards/tier-items/delete
// Remove UM item de preview de um rank. 404 se o item nao existir ou pertencer a
// outro rank. Auditado em sucesso E falha (PaymentAuditLog, actorType admin_future).
export async function postAdminDeleteTierItemController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = deleteTierItemBodySchema.parse(request.body ?? {});
  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);
  const metadata = { tierCode: body.tierCode, itemId: body.id };

  try {
    assertResetConfirmationCode(body.confirmationCode);

    const result = await userRewardCycleService.deleteTierItem({
      tierCode: body.tierCode,
      id: body.id
    });

    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_TIER_ITEM_DELETED",
      entityType: "reward_tier_item",
      userId: null,
      requestInfo,
      success: true,
      metadata
    });

    reply.send({ ok: true, ...result });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_TIER_ITEM_DELETED",
      entityType: "reward_tier_item",
      userId: null,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao remover item do rank.",
      metadata
    });
    throw error;
  }
}

export async function putAdminRewardScaleConfigController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = replaceRewardScaleConfigBodySchema.parse(request.body ?? {});
  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);

  try {
    assertResetConfirmationCode(body.confirmationCode);
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_SCALE_CONFIG_REPLACED",
      entityType: "reward_tier",
      userId: null,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Codigo de confirmacao invalido."
    });
    throw error;
  }

  try {
    const config = await userRewardCycleService.replaceAdminRewardScaleConfig({
      adminUserId: actorId,
      requestInfo,
      tiers: body.tiers
    });

    reply.send({
      ok: true,
      ...config
    });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_SCALE_CONFIG_REPLACED",
      entityType: "reward_tier",
      userId: null,
      requestInfo,
      success: false,
      reason: error instanceof AppError
        ? error.message
        : "Erro ao atualizar configuracao da escala.",
      metadata: {
        rankKeys: body.tiers.map((tier) => tier.rankKey)
      }
    });
    throw error;
  }
}

// POST /admin/rewards/reset-user
// Reset individual da Escala de Recompensas: encerra o ciclo ativo de UM usuario e abre
// um novo preservando a sobra (carry-over), diferente do reset em massa (que zera tudo).
// O usuario e resolvido pelo login da conta do jogo (GameAccount.gameLogin, banco do site).
// 404 se a conta nao existir. Auditado em sucesso E falha (PaymentAuditLog, actorType
// admin_future) — codigo de confirmacao invalido tambem gera audit success:false.
export async function postAdminResetRewardScaleUserController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = resetRewardScaleUserBodySchema.parse(request.body ?? {});

  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);

  let resolvedUserId: string | null = null;
  let result: Awaited<ReturnType<typeof userRewardCycleService.resetUserActiveCycle>>;

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);

    if (body.userId) {
      const user = await prisma.user.findUnique({
        where: { id: body.userId },
        select: { id: true }
      });

      if (!user) {
        throw new AppError(404, "NOT_FOUND", "Usuario nao encontrado.");
      }

      resolvedUserId = user.id;
    } else if (body.gameLogin) {
      const gameAccount = await prisma.gameAccount.findUnique({
        where: { gameLogin: body.gameLogin },
        select: { userId: true }
      });

      if (!gameAccount) {
        throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
      }

      resolvedUserId = gameAccount.userId;
    }

    if (!resolvedUserId) {
      throw new AppError(400, "BAD_REQUEST", "Usuario nao informado.");
    }

    result = await userRewardCycleService.resetUserActiveCycle({
      userId: resolvedUserId,
      requestInfo
    });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_SINGLE_RESET",
      entityType: "user_reward_cycle",
      userId: resolvedUserId,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao resetar escala do usuario.",
      metadata: {
        userId: body.userId ?? null,
        gameLogin: body.gameLogin ?? null,
        hasReason: Boolean(body.reason)
      }
    });
    throw error;
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId,
    eventType: "ADMIN_REWARD_SINGLE_RESET",
    entityType: "user_reward_cycle",
    userId: resolvedUserId,
    requestInfo,
    success: true,
    metadata: {
      gameLogin: body.gameLogin ?? null,
      reason: body.reason ?? null,
      previousCycleNumber: result.previousCycleNumber,
      nextCycleNumber: result.nextCycleNumber,
      previousPoints: result.previous.points,
      currentPoints: result.current.points,
      previousClaimedRanks: result.previous.claimedRanks,
      currentClaimedRanks: result.current.claimedRanks
    }
  });

  reply.send({
    ok: true,
    userId: resolvedUserId,
    gameLogin: body.gameLogin ?? null,
    previous: result.previous,
    current: result.current,
    previousCycleNumber: result.previousCycleNumber,
    nextCycleNumber: result.nextCycleNumber,
    resetAt: result.resetAt
  });
}

export async function postAdminResetRewardScaleController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = resetRewardScaleBodySchema.parse(request.body ?? {});
  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);

  try {
    assertResetConfirmationCode(body.confirmationCode);

    if (body.confirmationText !== "RESETAR TODAS") {
      throw new AppError(403, "FORBIDDEN", "Texto de confirmacao invalido.");
    }

    const result = await userRewardCycleService.resetAllActiveCycles({
      adminUserId: actorId,
      requestInfo,
      reason: body.reason ?? null
    });

    reply.send({
      ok: true,
      ...result
    });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_MASS_RESET",
      entityType: "user_reward_cycle",
      userId: null,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao resetar escala.",
      metadata: {
        hasReason: Boolean(body.reason),
        confirmationTextMatched: body.confirmationText === "RESETAR TODAS"
      }
    });
    throw error;
  }
}

// POST /admin/rewards/grant-tier
// Reconciliacao manual de um rank da Escala de Recompensas para UM usuario, resolvido pelo
// login da conta do jogo (GameAccount.gameLogin, banco do site). Acao unica: marca o tier
// como JA RESGATADO (claim + rewardDelivery "delivered_manual") SEM disparar entrega real no
// jogo — usada quando a caixa ja foi entregue manualmente por fora (credit-ap/send-item),
// evitando entrega duplicada. NAO mexe no accumulatedUp. 404 se conta ou tier nao existirem.
// Auditado em sucesso E falha (PaymentAuditLog, actorType admin_future) — codigo de
// confirmacao invalido tambem gera audit success:false, no mesmo bloco.
export async function postAdminGrantRewardTierController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = grantRewardTierBodySchema.parse(request.body ?? {});

  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);

  let resolvedUserId: string | null = null;
  let result: Awaited<ReturnType<typeof userRewardCycleService.adminGrantTier>>;

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);

    const gameAccount = await prisma.gameAccount.findUnique({
      where: { gameLogin: body.gameLogin },
      select: { userId: true }
    });

    if (!gameAccount) {
      throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
    }

    resolvedUserId = gameAccount.userId;

    result = await userRewardCycleService.adminGrantTier({
      userId: gameAccount.userId,
      tierCode: body.tierCode,
      requestInfo
    });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_GRANT_TIER",
      entityType: "user_reward_cycle",
      userId: resolvedUserId,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao conceder rank ao usuario.",
      metadata: {
        gameLogin: body.gameLogin,
        tierCode: body.tierCode
      }
    });
    throw error;
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId,
    eventType: "ADMIN_REWARD_GRANT_TIER",
    entityType: "user_reward_cycle",
    userId: resolvedUserId,
    requestInfo,
    success: true,
    metadata: {
      gameLogin: body.gameLogin,
      tierCode: result.tierCode,
      // Reconciliacao manual: marca resgatado sem entrega no jogo (nenhum GameDelivery criado).
      reconciliation: true,
      gameDeliveryDispatched: false,
      accumulatedUp: result.accumulatedUp,
      cycleNumber: result.cycleNumber,
      deliveryStatus: result.deliveryStatus,
      cycleCompleted: result.cycleCompleted
    }
  });

  reply.send({
    ok: true,
    gameLogin: body.gameLogin,
    tierCode: result.tierCode,
    reconciliation: true,
    accumulatedUp: result.accumulatedUp,
    cycleNumber: result.cycleNumber,
    deliveryStatus: result.deliveryStatus,
    cycleCompleted: result.cycleCompleted
  });
}

// POST /admin/rewards/set-progress
// Ajuste manual do progresso (UP) da Escala de Recompensas de UM usuario, resolvido pelo
// login da conta do jogo (GameAccount.gameLogin, banco do site). SOMA amount ao accumulatedUp
// do ciclo ativo (aditivo — amount pode ser negativo), com piso em 0. Usado para reconciliar
// o progresso do site com recargas feitas fora do fluxo automatico. NAO cria claim, NAO
// entrega, NAO conclui ciclo. 404 se a conta nao existir. Auditado em sucesso E falha
// (PaymentAuditLog, actorType admin_future) — codigo de confirmacao invalido tambem gera
// audit success:false, no mesmo bloco.
export async function postAdminSetRewardProgressController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = setRewardProgressBodySchema.parse(request.body ?? {});

  const actorId = request.adminActor?.userId ?? null;
  const requestInfo = getRequestInfo(request);

  let resolvedUserId: string | null = null;
  let result: Awaited<ReturnType<typeof userRewardCycleService.adminSetProgress>>;

  try {
    // Dentro do bloco auditado: um codigo invalido tambem gera audit success:false.
    assertResetConfirmationCode(body.confirmationCode);

    const gameAccount = await prisma.gameAccount.findUnique({
      where: { gameLogin: body.gameLogin },
      select: { userId: true }
    });

    if (!gameAccount) {
      throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
    }

    resolvedUserId = gameAccount.userId;

    result = await userRewardCycleService.adminSetProgress({
      userId: gameAccount.userId,
      amount: body.amount,
      requestInfo
    });
  } catch (error) {
    await recordPaymentAudit(prisma, {
      actorType: "admin_future",
      actorId,
      eventType: "ADMIN_REWARD_SET_PROGRESS",
      entityType: "user_reward_cycle",
      userId: resolvedUserId,
      requestInfo,
      success: false,
      reason: error instanceof AppError ? error.message : "Erro ao ajustar progresso do usuario.",
      metadata: {
        gameLogin: body.gameLogin,
        amount: body.amount
      }
    });
    throw error;
  }

  await recordPaymentAudit(prisma, {
    actorType: "admin_future",
    actorId,
    eventType: "ADMIN_REWARD_SET_PROGRESS",
    entityType: "user_reward_cycle",
    userId: resolvedUserId,
    requestInfo,
    success: true,
    metadata: {
      gameLogin: body.gameLogin,
      amount: body.amount,
      previousAccumulatedUp: result.previousAccumulatedUp,
      newAccumulatedUp: result.newAccumulatedUp,
      floored: result.floored,
      changed: result.changed,
      cycleNumber: result.cycleNumber
    }
  });

  reply.send({
    ok: true,
    gameLogin: body.gameLogin,
    amount: body.amount,
    previousAccumulatedUp: result.previousAccumulatedUp,
    newAccumulatedUp: result.newAccumulatedUp,
    floored: result.floored,
    cycleNumber: result.cycleNumber
  });
}
