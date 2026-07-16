import type { FastifyReply, FastifyRequest } from "fastify";

import { prisma } from "../../database/prisma.js";
import { assertResetConfirmationCode } from "../admin/admin.controller.js";
import { BATTLE_PASS_REWARD_TYPE_ITEM } from "./battle-pass.logic.js";
import { replaceBattlePassRewardsBodySchema } from "./battle-pass.schemas.js";
import { ensureCurrentBattlePassSeasonTx } from "./battle-pass.service.js";

function getRequestAuditData(request: FastifyRequest) {
  return {
    adminId: request.adminActor?.userId ?? null,
    ip: request.ip,
    userAgent: request.headers["user-agent"]
  };
}

function serializeSeason(
  season: {
    id: string;
    year: number;
    month: number;
    startsAt: Date;
    endsAt: Date;
    status: string;
    rewards: Array<{
      level: number;
      track: string;
      rewardType: string;
      itemId: number;
      quantity: number;
    }>;
  }
) {
  return {
    season: {
      id: season.id,
      year: season.year,
      month: season.month,
      startsAt: season.startsAt,
      endsAt: season.endsAt,
      status: season.status
    },
    rewards: season.rewards.map((reward) => ({
      level: reward.level,
      track: reward.track,
      rewardType: reward.rewardType,
      itemId: reward.itemId,
      quantity: reward.quantity
    }))
  };
}

async function getCurrentSeasonWithRewards() {
  return prisma.$transaction(async (tx) => {
    const season = await ensureCurrentBattlePassSeasonTx(tx);
    return tx.battlePassSeason.findUniqueOrThrow({
      where: { id: season.id },
      include: {
        rewards: {
          orderBy: [{ level: "asc" }, { track: "asc" }]
        }
      }
    });
  });
}

export async function getCurrentBattlePassController(
  _request: FastifyRequest,
  reply: FastifyReply
) {
  reply.send(serializeSeason(await getCurrentSeasonWithRewards()));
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

    const season = await prisma.$transaction(async (tx) => {
      const currentSeason = await ensureCurrentBattlePassSeasonTx(tx);

      await Promise.all(
        body.rewards.map((reward) =>
          tx.battlePassReward.upsert({
            where: {
              seasonId_level_track: {
                seasonId: currentSeason.id,
                level: reward.level,
                track: reward.track
              }
            },
            update: {
              rewardType: reward.rewardType,
              itemId: reward.itemId,
              quantity: reward.quantity
            },
            create: {
              seasonId: currentSeason.id,
              level: reward.level,
              track: reward.track,
              rewardType: reward.rewardType,
              itemId: reward.itemId,
              quantity: reward.quantity
            }
          })
        )
      );

      return tx.battlePassSeason.findUniqueOrThrow({
        where: { id: currentSeason.id },
        include: {
          rewards: {
            orderBy: [{ level: "asc" }, { track: "asc" }]
          }
        }
      });
    });

    await prisma.adminAuditLog.create({
      data: {
        ...audit,
        action: "ADMIN_BATTLE_PASS_REWARDS_REPLACED",
        targetType: "battle_pass_season",
        targetId: season.id,
        metadata: {
          rewardCount: body.rewards.length,
          rewardType: BATTLE_PASS_REWARD_TYPE_ITEM
        }
      }
    });

    reply.send({ ok: true, ...serializeSeason(season) });
  } catch (error) {
    await prisma.adminAuditLog.create({
      data: {
        ...audit,
        action: "ADMIN_BATTLE_PASS_REWARDS_REPLACE_FAILED",
        targetType: "battle_pass_season",
        metadata: {
          rewardCount: body.rewards.length,
          reason: error instanceof Error ? error.message : "Erro ao atualizar catalogo do Passe de Batalha."
        }
      }
    }).catch(() => {});

    throw error;
  }
}
