import { Prisma, type GameDelivery } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { gfDatabaseService } from "./gf-database.service.js";

type DeliveryClient = Prisma.TransactionClient | typeof prisma;

type CreateCreditApDeliveryInput = {
  userId: string;
  orderId: string;
  paymentId: string;
  rewardDeliveryId: string;
  apAmount: number;
  requestInfo?: AuditRequestInfo;
};

type CreateRewardBoxDeliveryInput = {
  userId: string;
  userRewardCycleId: string;
  rewardDeliveryId: string;
  rewardTierClaimId: string;
  rewardTierCode: string;
  itemId: number;
  requestInfo?: AuditRequestInfo;
};

type CreateDailyLoginItemDeliveryInput = {
  userId: string;
  dailyLoginCycleId: string;
  rewardDeliveryId: string;
  dailyLoginClaimId: string;
  day: number;
  itemId: number;
  itemQuantity: number;
  requestInfo?: AuditRequestInfo;
};

type CreateBattlePassItemDeliveryInput = {
  userId: string;
  seasonId: string;
  battlePassClaimId: string;
  rewardDeliveryId: string;
  level: number;
  track: string;
  itemId: number;
  itemQuantity: number;
  requestInfo?: AuditRequestInfo;
};

function getSafeErrorMessage(error: unknown) {
  if (error instanceof AppError) {
    return error.message;
  }

  return "Falha ao processar entrega no jogo.";
}

function maskAccountName(value: string | null | undefined) {
  if (!value) {
    return null;
  }

  if (value.length <= 2) {
    return `${value[0] ?? "*"}*`;
  }

  return `${value.slice(0, 2)}***${value.slice(-1)}`;
}

export class GameDeliveryService {
  async createManualPurchaseCreditTx(
    tx: Prisma.TransactionClient,
    input: { userId: string; walletTransactionId: string; rewardDeliveryId: string; apAmount: number; gameLogin: string; requestInfo?: AuditRequestInfo }
  ) {
    if (input.apAmount <= 0) {
      throw new AppError(409, "CONFLICT", "Quantidade de AP invalida para entrega.");
    }
    const idempotencyKey = `game-manual-purchase:${input.walletTransactionId}`;
    const delivery = await tx.gameDelivery.create({
      data: {
        userId: input.userId,
        type: "CREDIT_AP",
        status: "pending",
        idempotencyKey,
        rewardDeliveryId: input.rewardDeliveryId,
        gfAccountName: input.gameLogin,
        apAmount: input.apAmount
      }
    });
    await recordPaymentAudit(tx, {
      actorType: "system",
      eventType: "GAME_DELIVERY_CREATED",
      entityType: "game_delivery",
      entityId: delivery.id,
      userId: input.userId,
      rewardDeliveryId: input.rewardDeliveryId,
      walletTransactionId: input.walletTransactionId,
      idempotencyKey,
      requestInfo: input.requestInfo,
      success: true,
      metadata: { type: "CREDIT_AP", sourceType: "manual_external_purchase", apAmount: input.apAmount }
    });
    return delivery;
  }

  async createCreditApDeliveryTx(
    tx: Prisma.TransactionClient,
    input: CreateCreditApDeliveryInput
  ) {
    if (input.apAmount <= 0) {
      throw new AppError(409, "CONFLICT", "Quantidade de AP invalida para entrega.");
    }

    const idempotencyKey = `game-credit-ap:order:${input.orderId}`;
    const existing = await tx.gameDelivery.findUnique({
      where: {
        idempotencyKey
      }
    });

    if (existing) {
      return existing;
    }

    const gfAccountName = await this.findLinkedGfAccountNameTx(tx, input.userId);
    const delivery = await tx.gameDelivery.create({
      data: {
        userId: input.userId,
        type: "CREDIT_AP",
        status: gfAccountName ? "pending" : "failed",
        idempotencyKey,
        orderId: input.orderId,
        paymentId: input.paymentId,
        rewardDeliveryId: input.rewardDeliveryId,
        gfAccountName,
        apAmount: input.apAmount,
        lastError: gfAccountName ? null : "Conta GF vinculada nao encontrada."
      }
    });

    await recordPaymentAudit(tx, {
      actorType: "system",
      eventType: "GAME_DELIVERY_CREATED",
      entityType: "game_delivery",
      entityId: delivery.id,
      userId: input.userId,
      orderId: input.orderId,
      paymentId: input.paymentId,
      rewardDeliveryId: input.rewardDeliveryId,
      idempotencyKey,
      requestInfo: input.requestInfo,
      success: Boolean(gfAccountName),
      reason: gfAccountName ? null : "missing_linked_gf_account",
      metadata: {
        type: "CREDIT_AP",
        status: delivery.status,
        apAmount: input.apAmount,
        gfAccountName: maskAccountName(gfAccountName)
      }
    });

    return delivery;
  }

  async createRewardBoxDeliveryTx(
    tx: Prisma.TransactionClient,
    input: CreateRewardBoxDeliveryInput
  ) {
    if (input.itemId <= 0) {
      throw new AppError(409, "CONFLICT", "Recompensa indisponivel no momento.");
    }

    // Espelho da allowlist (falha ja no resgate, antes de criar a entrega), alem da
    // checagem final antes da escrita no banco do jogo. A allowlist e dinamica: aceita
    // box_item_id de uma opcao ativa da Escala, com fallback para o campo legado
    // box_game_item_id do rank.
    await this.assertRewardBoxItemAllowed(tx, input.itemId, "claim");

    const idempotencyKey =
      `game-reward-box:cycle:${input.userRewardCycleId}:tier:${input.rewardTierCode}:user:${input.userId}`;
    const existing = await tx.gameDelivery.findUnique({
      where: {
        idempotencyKey
      }
    });

    if (existing) {
      return existing;
    }

    const gfAccountName = await this.findLinkedGfAccountNameTx(tx, input.userId);
    const delivery = await tx.gameDelivery.create({
      data: {
        userId: input.userId,
        type: "REWARD_BOX",
        status: gfAccountName ? "pending" : "failed",
        idempotencyKey,
        rewardDeliveryId: input.rewardDeliveryId,
        rewardTierClaimId: input.rewardTierClaimId,
        rewardTierCode: input.rewardTierCode,
        gfAccountName,
        itemId: input.itemId,
        itemQuantity: 1,
        point: 0,
        lastError: gfAccountName ? null : "Conta GF vinculada nao encontrada."
      }
    });

    await recordPaymentAudit(tx, {
      actorType: "system",
      eventType: "GAME_DELIVERY_CREATED",
      entityType: "game_delivery",
      entityId: delivery.id,
      userId: input.userId,
      idempotencyKey,
      requestInfo: input.requestInfo,
      success: Boolean(gfAccountName),
      reason: gfAccountName ? null : "missing_linked_gf_account",
      metadata: {
        type: "REWARD_BOX",
        status: delivery.status,
        rewardDeliveryId: input.rewardDeliveryId,
        rewardTierCode: input.rewardTierCode,
        gfAccountName: maskAccountName(gfAccountName)
      }
    });

    return delivery;
  }

  async createDailyLoginItemDeliveryTx(
    tx: Prisma.TransactionClient,
    input: CreateDailyLoginItemDeliveryInput
  ) {
    if (input.itemId <= 0 || input.itemQuantity <= 0) {
      throw new AppError(409, "CONFLICT", "Recompensa indisponivel no momento.");
    }

    await this.assertRewardItemAllowed(tx, input.itemId, "claim");

    const idempotencyKey =
      `game-daily-login:cycle:${input.dailyLoginCycleId}:day:${input.day}:user:${input.userId}`;
    const existing = await tx.gameDelivery.findUnique({
      where: {
        idempotencyKey
      }
    });

    if (existing) {
      return existing;
    }

    const gfAccountName = await this.findLinkedGfAccountNameTx(tx, input.userId);
    const delivery = await tx.gameDelivery.create({
      data: {
        userId: input.userId,
        type: "REWARD_BOX",
        status: gfAccountName ? "pending" : "failed",
        idempotencyKey,
        rewardDeliveryId: input.rewardDeliveryId,
        gfAccountName,
        itemId: input.itemId,
        itemQuantity: input.itemQuantity,
        point: 0,
        lastError: gfAccountName ? null : "Conta GF vinculada nao encontrada."
      }
    });

    await recordPaymentAudit(tx, {
      actorType: "system",
      eventType: "GAME_DELIVERY_CREATED",
      entityType: "game_delivery",
      entityId: delivery.id,
      userId: input.userId,
      rewardDeliveryId: input.rewardDeliveryId,
      idempotencyKey,
      requestInfo: input.requestInfo,
      success: Boolean(gfAccountName),
      reason: gfAccountName ? null : "missing_linked_gf_account",
      metadata: {
        type: "REWARD_BOX",
        source: "daily_login",
        status: delivery.status,
        dailyLoginClaimId: input.dailyLoginClaimId,
        dailyLoginDay: input.day,
        itemId: input.itemId,
        itemQuantity: input.itemQuantity,
        gfAccountName: maskAccountName(gfAccountName)
      }
    });

    return delivery;
  }

  async createBattlePassItemDeliveryTx(
    tx: Prisma.TransactionClient,
    input: CreateBattlePassItemDeliveryInput
  ) {
    if (input.itemId <= 0 || input.itemQuantity <= 0) {
      throw new AppError(409, "CONFLICT", "Recompensa indisponivel no momento.");
    }

    await this.assertRewardItemAllowed(tx, input.itemId, "claim");

    const idempotencyKey =
      `game-battle-pass:season:${input.seasonId}:level:${input.level}:track:${input.track}:user:${input.userId}`;
    const existing = await tx.gameDelivery.findUnique({
      where: {
        idempotencyKey
      }
    });

    if (existing) {
      return existing;
    }

    const gfAccountName = await this.findLinkedGfAccountNameTx(tx, input.userId);
    const delivery = await tx.gameDelivery.create({
      data: {
        userId: input.userId,
        type: "BATTLE_PASS",
        status: gfAccountName ? "pending" : "failed",
        idempotencyKey,
        rewardDeliveryId: input.rewardDeliveryId,
        gfAccountName,
        itemId: input.itemId,
        itemQuantity: input.itemQuantity,
        point: 0,
        lastError: gfAccountName ? null : "Conta GF vinculada nao encontrada."
      }
    });

    await recordPaymentAudit(tx, {
      actorType: "system",
      eventType: "GAME_DELIVERY_CREATED",
      entityType: "game_delivery",
      entityId: delivery.id,
      userId: input.userId,
      rewardDeliveryId: input.rewardDeliveryId,
      idempotencyKey,
      requestInfo: input.requestInfo,
      success: Boolean(gfAccountName),
      reason: gfAccountName ? null : "missing_linked_gf_account",
      metadata: {
        type: "BATTLE_PASS",
        source: "battle_pass",
        status: delivery.status,
        battlePassClaimId: input.battlePassClaimId,
        seasonId: input.seasonId,
        level: input.level,
        track: input.track,
        itemId: input.itemId,
        itemQuantity: input.itemQuantity,
        gfAccountName: maskAccountName(gfAccountName)
      }
    });

    return delivery;
  }

  async processDeliveryById(deliveryId: string, requestInfo?: AuditRequestInfo) {
    const delivery = await prisma.gameDelivery.findUnique({
      where: {
        id: deliveryId
      }
    });

    if (!delivery || delivery.status === "delivered") {
      return delivery;
    }

    if (!env.GAME_DELIVERY_ENABLED) {
      await prisma.gameDelivery.updateMany({
        where: {
          id: delivery.id,
          status: { in: ["pending", "failed"] }
        },
        data: {
          status: "pending",
          lockedAt: null,
          lastError: "GAME_DELIVERY_ENABLED=false; aguardando processamento."
        }
      });
      await this.recordDeliveryAudit(prisma, delivery, {
        eventType: "GAME_DELIVERY_SKIPPED_DISABLED",
        requestInfo,
        success: true,
        reason: "game_delivery_disabled"
      });

      return prisma.gameDelivery.findUnique({
        where: {
          id: delivery.id
        }
      });
    }

    const lockResult = await prisma.gameDelivery.updateMany({
      where: {
        id: delivery.id,
        status: {
          in: ["pending", "failed"]
        },
        attempts: {
          lt: delivery.maxAttempts
        }
      },
      data: {
        status: "processing",
        lockedAt: new Date(),
        attempts: {
          increment: 1
        }
      }
    });

    if (lockResult.count !== 1) {
      return prisma.gameDelivery.findUnique({
        where: {
          id: delivery.id
        }
      });
    }

    const lockedDelivery = await prisma.gameDelivery.findUniqueOrThrow({
      where: {
        id: delivery.id
      }
    });

    let externalWriteDispatched = false;
    let externalWriteConfirmed = false;

    try {
      const balanceSnapshot = await this.processLockedDelivery(lockedDelivery, () => {
        externalWriteDispatched = true;
      });
      // A escrita no banco GF terminou com sucesso. A partir deste ponto qualquer
      // falha e apenas de bookkeeping no site; retentar a entrega duplicaria AP/item.
      externalWriteConfirmed = true;
      const deliveredTransition = balanceSnapshot ? await prisma.$transaction(async (tx) => {
        const deliveredAt = new Date();
        const transition = await tx.gameDelivery.updateMany({
          where: { id: lockedDelivery.id, status: "processing" },
          data: { status: "delivered", deliveredAt, lockedAt: null, lastError: null }
        });
        if (transition.count === 1) {
          const receipt = await tx.manualRechargeAudit.updateMany({
            where: { gameDeliveryId: lockedDelivery.id, status: { in: ["pending", "processing"] }, rcAdded: balanceSnapshot.rcAdded },
            data: { status: "delivered", rcBefore: balanceSnapshot.rcBefore, rcAfter: balanceSnapshot.rcAfter, deliveredAt }
          });
          if (receipt.count !== 1) throw new AppError(409, "MANUAL_AUDIT_MISSING", "Comprovante da recarga ausente.");
        }
        return transition;
      }) : await prisma.gameDelivery.updateMany({
        where: { id: lockedDelivery.id, status: "processing" },
        data: { status: "delivered", deliveredAt: new Date(), lockedAt: null, lastError: null }
      });

      if (deliveredTransition.count !== 1) {
        return prisma.gameDelivery.findUnique({ where: { id: lockedDelivery.id } });
      }

      const delivered = await prisma.gameDelivery.findUniqueOrThrow({
        where: { id: lockedDelivery.id }
      });

      if (delivered.rewardTierClaimId) {
        await prisma.userRewardTierClaim.update({
          where: {
            id: delivered.rewardTierClaimId
          },
          data: {
            status: "claimed",
            deliveryStatus: "delivered"
          }
        });
      }

      await prisma.dailyLoginClaim.updateMany({
        where: {
          gameDeliveryId: delivered.id
        },
        data: {
          status: "claimed",
          deliveryStatus: "delivered"
        }
      });

      if (delivered.rewardDeliveryId) {
        await prisma.rewardDelivery.update({
          where: {
            id: delivered.rewardDeliveryId
          },
          data: {
            status: "delivered",
            deliveredAt: delivered.deliveredAt
          }
        });
      }

      await this.recordDeliveryAudit(prisma, delivered, {
        eventType: "GAME_DELIVERY_DELIVERED",
        requestInfo,
        success: true
      });

      return delivered;
    } catch (error) {
      const safeError = getSafeErrorMessage(error);

      if (externalWriteDispatched) {
        const outcomeDescription = externalWriteConfirmed
          ? "Escrita no banco GF confirmada; falha posterior no site"
          : "Chamada ao banco GF enviada sem confirmacao; resultado externo desconhecido";
        const unknownTransition = await prisma.gameDelivery.updateMany({
          where: {
            id: lockedDelivery.id,
            status: "processing"
          },
          data: {
            status: "unknown_external_outcome",
            lockedAt: null,
            lastError: `${outcomeDescription}: ${safeError}`
          }
        });
        if (unknownTransition.count === 1 && lockedDelivery.idempotencyKey.startsWith("game-manual-purchase:")) {
          await prisma.manualRechargeAudit.updateMany({
            where: { gameDeliveryId: lockedDelivery.id, status: { not: "delivered" } },
            data: { status: "unknown_external_outcome" }
          });
        }

        if (unknownTransition.count !== 1) {
          return prisma.gameDelivery.findUnique({ where: { id: lockedDelivery.id } });
        }

        const unknownOutcome = await prisma.gameDelivery.findUniqueOrThrow({
          where: { id: lockedDelivery.id }
        });

        await this.recordDeliveryAudit(prisma, unknownOutcome, {
          eventType: "GAME_DELIVERY_UNKNOWN_EXTERNAL_OUTCOME",
          requestInfo,
          success: false,
          reason: safeError
        });

        return unknownOutcome;
      }

      const failedTransition = await prisma.gameDelivery.updateMany({
        where: {
          id: lockedDelivery.id,
          status: "processing"
        },
        data: {
          status: "failed",
          lockedAt: null,
          lastError: safeError
        }
      });
      if (failedTransition.count === 1 && lockedDelivery.idempotencyKey.startsWith("game-manual-purchase:")) {
        await prisma.manualRechargeAudit.updateMany({
          where: { gameDeliveryId: lockedDelivery.id, status: { not: "delivered" } },
          data: { status: "failed" }
        });
      }

      if (failedTransition.count !== 1) {
        return prisma.gameDelivery.findUnique({ where: { id: lockedDelivery.id } });
      }

      const failed = await prisma.gameDelivery.findUniqueOrThrow({
        where: { id: lockedDelivery.id }
      });

      if (failed.rewardTierClaimId) {
        await prisma.userRewardTierClaim.update({
          where: {
            id: failed.rewardTierClaimId
          },
          data: {
            deliveryStatus: "failed"
          }
        });
      }

      await prisma.dailyLoginClaim.updateMany({
        where: {
          gameDeliveryId: failed.id
        },
        data: {
          deliveryStatus: "failed"
        }
      });

      if (failed.rewardDeliveryId) {
        await prisma.rewardDelivery.update({
          where: {
            id: failed.rewardDeliveryId
          },
          data: {
            status: "failed",
            failedAt: new Date(),
            lastError: safeError
          }
        });
      }

      await this.recordDeliveryAudit(prisma, failed, {
        eventType: "GAME_DELIVERY_FAILED",
        requestInfo,
        success: false,
        reason: safeError
      });

      return failed;
    }
  }

  async processPendingDeliveries(limit = 20) {
    // Nao sabemos se uma escrita no banco GF terminou quando o processo caiu depois
    // de adquirir o lock. Sem uma constraint idempotente controlada no banco legado,
    // retentar automaticamente poderia duplicar AP/item. O lease expirado vai para um
    // estado explicito de reconciliacao manual, visivel no painel administrativo.
    const staleBefore = new Date(Date.now() - env.GAME_DELIVERY_LEASE_MINUTES * 60 * 1000);
    await prisma.gameDelivery.updateMany({
      where: {
        status: "processing",
        lockedAt: { lte: staleBefore }
      },
      data: {
        status: "unknown_external_outcome",
        lockedAt: null,
        lastError: "Lease expirou durante escrita no banco GF; reconciliacao manual obrigatoria."
      }
    });
    await prisma.manualRechargeAudit.updateMany({
      where: { status: { in: ["pending", "processing"] }, gameDelivery: { status: "unknown_external_outcome" } },
      data: { status: "unknown_external_outcome" }
    });

    const deliveries = await prisma.gameDelivery.findMany({
      where: {
        status: {
          in: ["pending", "failed"]
        },
        // A comparacao entre colunas acontece no banco. Registros mortos nao ocupam
        // mais as vagas do lote e, portanto, nao bloqueiam entregas mais recentes.
        attempts: {
          lt: prisma.gameDelivery.fields.maxAttempts
        }
      },
      orderBy: {
        createdAt: "asc"
      },
      take: limit
    });
    const results = [];

    for (const delivery of deliveries) {
      results.push(await this.processDeliveryById(delivery.id));
    }

    return results;
  }

  private async processLockedDelivery(delivery: GameDelivery, onExternalDispatch: () => void) {
    if (delivery.paymentId) {
      const payment = await prisma.payment.findUnique({
        where: { id: delivery.paymentId },
        select: { status: true }
      });
      if (payment?.status !== "approved") {
        throw new AppError(409, "CONFLICT", "Pagamento nao esta aprovado para entrega.");
      }
    }

    let gfAccountName = delivery.gfAccountName;

    if (!gfAccountName) {
      gfAccountName = await this.findLinkedGfAccountNameTx(prisma, delivery.userId);

      if (gfAccountName) {
        await prisma.gameDelivery.update({
          where: {
            id: delivery.id
          },
          data: {
            gfAccountName
          }
        });
      }
    }

    if (!gfAccountName) {
      throw new AppError(409, "CONFLICT", "Conta GF vinculada nao encontrada.");
    }

    if (delivery.type === "CREDIT_AP") {
      if (!delivery.apAmount || delivery.apAmount <= 0) {
        throw new AppError(409, "CONFLICT", "Quantidade de AP invalida.");
      }

      if (delivery.idempotencyKey.startsWith("game-manual-purchase:")) {
        const receipt = await prisma.manualRechargeAudit.findUnique({ where: { gameDeliveryId: delivery.id } });
        if (!receipt || receipt.rcAdded !== delivery.apAmount || receipt.gameLogin !== gfAccountName) {
          throw new AppError(409, "MANUAL_AUDIT_MISSING", "Comprovante da recarga ausente ou divergente.");
        }
        onExternalDispatch();
        return gfDatabaseService.creditApWithBalanceSnapshot({ accountName: gfAccountName, apAmount: delivery.apAmount });
      }
      onExternalDispatch();
      await gfDatabaseService.creditAp({
        accountName: gfAccountName,
        apAmount: delivery.apAmount
      });
      return;
    }

    if (delivery.type === "REWARD_BOX" || delivery.type === "BATTLE_PASS") {
      if (!delivery.itemId || !delivery.itemQuantity) {
        throw new AppError(409, "CONFLICT", "Recompensa indisponivel no momento.");
      }

      // Ultima linha de defesa antes de escrever no banco do jogo: revalida o itemId
      // contra a allowlist dinamica dos catalogos que podem enfileirar itens.
      await this.assertRewardItemAllowed(prisma, delivery.itemId, "delivery");

      onExternalDispatch();
      await gfDatabaseService.insertRewardBox({
        accountName: gfAccountName,
        itemId: delivery.itemId,
        itemQuantity: delivery.itemQuantity,
        point: delivery.point ?? 0
      });
      return;
    }

    throw new AppError(409, "CONFLICT", "Tipo de entrega invalido.");
  }

  // Allowlist dinamica de itemId de reward box: aceita ids configurados como opcao
  // ativa da Escala de Recompensas e preserva o fallback legado por box_game_item_id.
  // Rejeita (409) e loga qualquer id fora da lista.
  private async assertRewardBoxItemAllowed(
    client: DeliveryClient,
    itemId: number,
    context: "claim" | "delivery"
  ) {
    await this.assertRewardItemAllowed(client, itemId, context);
  }

  // Allowlist dinamica de itemId entregavel por fila: aceita caixas configuradas na
  // Escala de Recompensas e itens presentes no catalogo de Login Diario. O claim
  // diario ainda valida temporada ativa e dia antes de chegar aqui; esta e a ultima
  // linha de defesa compartilhada antes da escrita em gf_ls.item_receivable.
  private async assertRewardItemAllowed(
    client: DeliveryClient,
    itemId: number,
    context: "claim" | "delivery"
  ) {
    const rewardTierAllowedCount = await client.rewardTier.count({
      where: {
        isActive: true,
        OR: [
          {
            boxGameItemId: itemId
          },
          {
            options: {
              some: {
                isActive: true,
                boxItemId: itemId
              }
            }
          }
        ]
      }
    });
    const dailyLoginAllowedCount = await client.dailyLoginReward.count({
      where: {
        rewardType: "ITEM",
        itemId
      }
    });
    const battlePassAllowedCount = await client.battlePassReward.count({
      where: {
        rewardType: "ITEM",
        itemId
      }
    });

    if (
      rewardTierAllowedCount === 0 &&
      dailyLoginAllowedCount === 0 &&
      battlePassAllowedCount === 0
    ) {
      console.error(`reward item id rejeitado pela allowlist (${context})`, {
        itemId
      });
      throw new AppError(409, "CONFLICT", "Recompensa indisponivel no momento.");
    }
  }

  findLinkedGfAccountNameTx(client: DeliveryClient, userId: string) {
    return client.gameAccount
      .findFirst({
        where: {
          userId,
          status: {
            in: ["linked"]
          }
        },
        orderBy: {
          createdAt: "asc"
        },
        select: {
          gameLogin: true
        }
      })
      .then((account) => account?.gameLogin ?? null);
  }

  private recordDeliveryAudit(
    client: DeliveryClient,
    delivery: GameDelivery,
    input: {
      eventType: string;
      requestInfo?: AuditRequestInfo;
      success: boolean;
      reason?: string | null;
    }
  ) {
    return recordPaymentAudit(client, {
      actorType: "system",
      eventType: input.eventType,
      entityType: "game_delivery",
      entityId: delivery.id,
      userId: delivery.userId,
      orderId: delivery.orderId,
      paymentId: delivery.paymentId,
      rewardDeliveryId: delivery.rewardDeliveryId,
      idempotencyKey: delivery.idempotencyKey,
      requestInfo: input.requestInfo,
      success: input.success,
      reason: input.reason,
      metadata: {
        type: delivery.type,
        status: delivery.status,
        attempts: delivery.attempts,
        gfAccountName: maskAccountName(delivery.gfAccountName),
        rewardTierCode: delivery.rewardTierCode
      }
    });
  }
}

export const gameDeliveryService = new GameDeliveryService();
