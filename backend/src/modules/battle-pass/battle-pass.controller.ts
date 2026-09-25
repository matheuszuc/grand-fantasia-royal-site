import type { FastifyReply, FastifyRequest } from "fastify";

import { sessionCookieName } from "../../config/cookies.js";
import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import { authService } from "../auth/auth.service.js";
import { getHeaderValue, idempotencyKeySchema } from "../idempotency/idempotency.utils.js";
import {
  battlePassClaimBodySchema,
  battlePassEmptyBodySchema,
  battlePassPlayersQuerySchema,
  battlePassRewardParamsSchema,
  battlePassRewardSlotParamsSchema,
  deleteBattlePassRewardSlotBodySchema,
  replaceBattlePassRewardsBodySchema,
  resetBattlePassProgressBodySchema,
  upsertBattlePassRewardSlotBodySchema,
  updateBattlePassRewardBodySchema,
  updateBattlePassVisibilityBodySchema
} from "./battle-pass.schemas.js";
import { battlePassService } from "./battle-pass.service.js";
import { BATTLE_PASS_TOTAL_LEVELS } from "./battle-pass.logic.js";

function getRequestAuditData(request: FastifyRequest) {
  return {
    adminId: request.adminActor?.userId ?? null,
    apiKeyId: request.adminActor?.apiKeyId ?? null,
    scope: request.adminActor?.scope ?? null,
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    origin: request.url.startsWith("/admin/battle-pass")
      ? "Life Admin Tool"
      : "Battle Pass Admin API",
    path: request.routeOptions.url ?? request.url
  };
}

function getRequestInfo(request: FastifyRequest) {
  return {
    ip: request.ip,
    userAgent: request.headers["user-agent"],
    requestId: request.id,
    method: request.method,
    path: request.routeOptions.url ?? request.url
  };
}

async function getVerifiedUser(request: FastifyRequest) {
  const user = await authService.getCurrentUser(
    request.cookies[sessionCookieName],
    getRequestInfo(request)
  );
  await authService.requireVerifiedUser(user, getRequestInfo(request));

  return user;
}

function serializeSeason(
  season: {
    id: string;
    year: number;
    month: number;
    startsAt: Date;
    endsAt: Date;
    status: string;
    isPubliclyVisible: boolean;
    rewards: Array<{
      id: string;
      level: number;
      track: string;
      rewardType: string;
      itemId: number;
      itemName: string | null;
      quantity: number;
    }>;
  }
) {
  const rewards = season.rewards.map((reward) => ({
    rewardId: reward.id,
    level: reward.level,
    track: reward.track,
    rewardType: reward.rewardType,
    itemId: reward.itemId,
    itemName: reward.itemName,
    quantity: reward.quantity
  }));
  const rewardsBySlot = new Map(rewards.map((reward) => [`${reward.level}:${reward.track}`, reward]));
  const levels = Array.from({ length: BATTLE_PASS_TOTAL_LEVELS }, (_, index) => {
    const level = index + 1;

    return {
      level,
      free: rewardsBySlot.get(`${level}:FREE`) ?? null,
      premium: rewardsBySlot.get(`${level}:PREMIUM`) ?? null
    };
  });

  return {
    season: {
      id: season.id,
      year: season.year,
      month: season.month,
      startsAt: season.startsAt,
      endsAt: season.endsAt,
      status: season.status,
      isPubliclyVisible: season.isPubliclyVisible,
      maxLevel: BATTLE_PASS_TOTAL_LEVELS
    },
    levels,
    summary: {
      freeConfigured: rewards.filter((reward) => reward.track === "FREE").length,
      premiumConfigured: rewards.filter((reward) => reward.track === "PREMIUM").length,
      expectedPerTrack: BATTLE_PASS_TOTAL_LEVELS,
      totalRewards: rewards.length
    },
    rewards
  };
}

export async function getCurrentBattlePassController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(serializeSeason(await battlePassService.getCurrentSeasonWithRewards()));
}

export async function getCurrentBattlePassPlayersController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const query = battlePassPlayersQuerySchema.parse(request.query ?? {});
  reply.send(await battlePassService.getCurrentSeasonPlayers(query));
}

export async function getBattlePassCatalogController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(await battlePassService.getCurrentBattlePassCatalog());
}

export async function postCurrentBattlePassVisibilityController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = updateBattlePassVisibilityBodySchema.parse(request.body ?? {});
  const audit = getRequestAuditData(request);

  const season = await battlePassService.updateCurrentSeasonVisibility({
    isPubliclyVisible: body.isPubliclyVisible,
    audit
  });

  reply.send({
    ok: true,
    season: {
      id: season.id,
      isPubliclyVisible: season.isPubliclyVisible
    }
  });
}

export async function postCurrentBattlePassProgressResetController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = resetBattlePassProgressBodySchema.parse(request.body ?? {});
  assertResetConfirmationCode(body.confirmationCode);

  const reset = await battlePassService.resetCurrentSeasonProgress({
    audit: getRequestAuditData(request)
  });

  reply.send({ ok: true, reset });
}

export async function putCurrentBattlePassRewardsController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const body = replaceBattlePassRewardsBodySchema.parse(request.body ?? {});
  const audit = getRequestAuditData(request);

  try {
    // Mantem o mesmo segundo fator de confirmacao das escritas administrativas atuais.
    assertResetConfirmationCode(body.confirmationCode);

    const { season, changes } = await battlePassService.replaceCurrentSeasonRewards(body.rewards);

    await battlePassService.recordCurrentRewardsReplaceAudit({
      audit,
      action: "ADMIN_BATTLE_PASS_REWARDS_REPLACED",
      targetId: season.id,
      rewardCount: body.rewards.length,
      changes,
      result: "success"
    });

    reply.send({ ok: true, ...serializeSeason(season) });
  } catch (error) {
    await battlePassService.recordCurrentRewardsReplaceAudit({
      audit,
      action: "ADMIN_BATTLE_PASS_REWARDS_REPLACE_FAILED",
      rewardCount: body.rewards.length,
      result: "failure",
      reason: error instanceof Error ? error.message : "Erro ao atualizar catalogo do Passe de Batalha."
    }).catch(() => {});

    throw error;
  }
}

export async function putBattlePassRewardController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const params = battlePassRewardParamsSchema.parse(request.params ?? {});
  const body = updateBattlePassRewardBodySchema.parse(request.body ?? {});
  const audit = getRequestAuditData(request);

  try {
    assertResetConfirmationCode(body.confirmationCode);

    const { season, previous, reward } = await battlePassService.updateCurrentRewardById(
      params.rewardId,
      { itemId: body.itemId, quantity: body.quantity }
    );

    await battlePassService.recordRewardUpdateAudit({
      audit,
      action: "ADMIN_BATTLE_PASS_REWARD_UPDATED",
      targetId: reward.rewardId,
      seasonId: season.id,
      level: reward.level,
      track: reward.track,
      previous,
      next: {
        itemId: reward.itemId,
        quantity: reward.quantity
      },
      result: "success"
    });

    reply.send({ ok: true, reward });
  } catch (error) {
    await battlePassService.recordRewardUpdateAudit({
      audit,
      action: "ADMIN_BATTLE_PASS_REWARD_UPDATE_FAILED",
      targetId: params.rewardId,
      next: {
        itemId: body.itemId,
        quantity: body.quantity
      },
      result: "failure",
      reason: error instanceof Error ? error.message : "Erro ao atualizar recompensa do Passe de Batalha."
    }).catch(() => {});

    throw error;
  }
}

export async function putCurrentBattlePassRewardSlotController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const params = battlePassRewardSlotParamsSchema.parse(request.params ?? {});
  const body = upsertBattlePassRewardSlotBodySchema.parse(request.body ?? {});
  const audit = getRequestAuditData(request);

  try {
    assertResetConfirmationCode(body.confirmationCode);

    const { season, previous, reward, created } = await battlePassService.upsertCurrentRewardSlot(
      params.level,
      params.track,
      body
    );

    await battlePassService.recordRewardUpdateAudit({
      audit,
      action: created
        ? "ADMIN_BATTLE_PASS_REWARD_SLOT_CREATED"
        : "ADMIN_BATTLE_PASS_REWARD_SLOT_UPDATED",
      targetId: reward.rewardId,
      seasonId: season.id,
      level: reward.level,
      track: reward.track,
      previous: previous ?? undefined,
      next: {
        itemId: reward.itemId,
        quantity: reward.quantity
      },
      result: "success"
    });

    reply.send({ ok: true, created, reward });
  } catch (error) {
    await battlePassService.recordRewardUpdateAudit({
      audit,
      action: "ADMIN_BATTLE_PASS_REWARD_SLOT_UPSERT_FAILED",
      level: params.level,
      track: params.track,
      next: {
        itemId: body.itemId,
        quantity: body.quantity
      },
      result: "failure",
      reason: error instanceof Error ? error.message : "Erro ao salvar slot do Passe de Batalha."
    }).catch(() => {});

    throw error;
  }
}

export async function deleteCurrentBattlePassRewardSlotController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const params = battlePassRewardSlotParamsSchema.parse(request.params ?? {});
  const body = deleteBattlePassRewardSlotBodySchema.parse(request.body ?? {});
  const audit = getRequestAuditData(request);

  try {
    assertResetConfirmationCode(body.confirmationCode);

    const { season, reward } = await battlePassService.deleteCurrentRewardSlot(
      params.level,
      params.track
    );

    await battlePassService.recordRewardUpdateAudit({
      audit,
      action: "ADMIN_BATTLE_PASS_REWARD_SLOT_DELETED",
      targetId: reward.rewardId,
      seasonId: season.id,
      level: reward.level,
      track: reward.track,
      previous: {
        itemId: reward.itemId,
        quantity: reward.quantity
      },
      result: "success"
    });

    reply.send({ ok: true, deleted: true, reward });
  } catch (error) {
    await battlePassService.recordRewardUpdateAudit({
      audit,
      action: "ADMIN_BATTLE_PASS_REWARD_SLOT_DELETE_FAILED",
      level: params.level,
      track: params.track,
      result: "failure",
      reason: error instanceof Error ? error.message : "Erro ao remover slot do Passe de Batalha."
    }).catch(() => {});

    throw error;
  }
}

export async function getBattlePassStatusController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  battlePassEmptyBodySchema.parse(request.body ?? {});
  const user = await getVerifiedUser(request);
  reply.send(await battlePassService.getStatus(user.id));
}

export async function postBattlePassStartController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  battlePassEmptyBodySchema.parse(request.body ?? {});
  const user = await getVerifiedUser(request);
  reply.status(201).send(await battlePassService.start(user.id));
}

export async function postBattlePassClaimController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  const user = await getVerifiedUser(request);
  const body = battlePassClaimBodySchema.parse(request.body ?? {});
  const idempotencyKey = idempotencyKeySchema.parse(
    getHeaderValue(request.headers["idempotency-key"])
  );

  reply.status(201).send(await battlePassService.claimReward({
    userId: user.id,
    level: body.level,
    track: body.track,
    idempotencyKey,
    requestInfo: getRequestInfo(request)
  }));
}

export async function postBattlePassPremiumOrderController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  battlePassEmptyBodySchema.parse(request.body ?? {});
  const user = await getVerifiedUser(request);
  const idempotencyKey = idempotencyKeySchema.parse(
    getHeaderValue(request.headers["idempotency-key"])
  );

  const result = await battlePassService.createPremiumOrder({
    userId: user.id,
    idempotencyKey,
    requestInfo: getRequestInfo(request)
  });

  reply.status(result.statusCode).send(result.body);
}

// Recupera a compra Premium pendente da conta autenticada (ex.: depois de fechar o
// modal ou o navegador). Nunca cria cobranca; a resposta so contem dados da propria
// conta e o necessario para reexibir o Pix.
export async function postBattlePassPremiumPendingOrderController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  battlePassEmptyBodySchema.parse(request.body ?? {});
  const user = await getVerifiedUser(request);
  reply.send(await battlePassService.getPendingPremiumOrder(user.id, getRequestInfo(request)));
}

export async function postBattlePassSiteVisitController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  battlePassEmptyBodySchema.parse(request.body ?? {});
  const user = await getVerifiedUser(request);
  reply.send(await battlePassService.registerSiteVisit(user.id));
}
