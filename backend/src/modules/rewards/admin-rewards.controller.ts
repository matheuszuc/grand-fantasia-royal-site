import type { FastifyReply, FastifyRequest } from "fastify";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import {
  grantRewardTierBodySchema,
  replaceRewardScaleConfigBodySchema,
  resetRewardScaleUserBodySchema,
  setRewardProgressBodySchema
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

    const gameAccount = await prisma.gameAccount.findUnique({
      where: { gameLogin: body.gameLogin },
      select: { userId: true }
    });

    if (!gameAccount) {
      throw new AppError(404, "NOT_FOUND", "Conta do jogo nao encontrada.");
    }

    resolvedUserId = gameAccount.userId;

    result = await userRewardCycleService.resetUserActiveCycle({
      userId: gameAccount.userId,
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
      metadata: { gameLogin: body.gameLogin }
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
      gameLogin: body.gameLogin,
      previousCycleNumber: result.previousCycleNumber,
      nextCycleNumber: result.nextCycleNumber,
      accumulatedUp: result.accumulatedUp,
      carryOverUp: result.carryOverUp
    }
  });

  reply.send({
    ok: true,
    gameLogin: body.gameLogin,
    previousCycleNumber: result.previousCycleNumber,
    nextCycleNumber: result.nextCycleNumber,
    carryOverUp: result.carryOverUp
  });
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
