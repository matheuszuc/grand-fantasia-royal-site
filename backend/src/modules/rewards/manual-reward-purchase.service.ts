import { createHash } from "node:crypto";
import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { normalizeEmail } from "../../utils/normalize-email.js";
import { AppError } from "../../utils/safe-error.js";
import { gameDeliveryService } from "../game-delivery/game-delivery.service.js";
import { recordPaymentAudit, type AuditRequestInfo } from "../payments/audit.service.js";
import { userRewardCycleService } from "./reward-cycle.service.js";

type PurchaseInput = {
  userId: string;
  amount: number;
  externalReference: string;
  /** UUID gerado pelo frontend uma vez por intencao de recarga; ausente = frontend legado. */
  operationId?: string;
  confirmationText: string;
  actorId: string;
  requestInfo: AuditRequestInfo;
};

export function normalizeExternalReference(value: string) {
  return value.trim().toUpperCase();
}

function sha256(value: string) {
  return createHash("sha256").update(value).digest("hex");
}

// operationId e a chave de idempotencia real; a referencia vira texto livre e pode
// se repetir. Sem operationId (frontend legado em cache) mantem o comportamento
// antigo. Nunca gerar operationId no backend: um retry viraria outra recarga.
function resolveOperation(input: PurchaseInput) {
  if (input.operationId) {
    const operationId = input.operationId.toLowerCase();
    return {
      operationId,
      externalReference: input.externalReference.trim(),
      idempotencyKey: `manual_external_purchase_op:${sha256(operationId)}`,
      lockNamespace: "manual_external_purchase_op",
      lockKey: operationId,
      progressSourceId: operationId,
      conflict: () => new AppError(409, "MANUAL_PURCHASE_OPERATION_CONFLICT",
        "Esta operacao ja foi registrada com outros dados. Inicie uma nova recarga.")
    };
  }
  const externalReference = normalizeExternalReference(input.externalReference);
  return {
    operationId: null,
    externalReference,
    idempotencyKey: `manual_external_purchase:${sha256(externalReference)}`,
    lockNamespace: "manual_external_purchase",
    lockKey: externalReference,
    progressSourceId: externalReference,
    conflict: () => new AppError(409, "MANUAL_PURCHASE_REFERENCE_CONFLICT", "Referencia ja usada em outra compra.")
  };
}

function assertEligible(user: { status: string; emailVerifiedAt: Date | null }) {
  if (user.status !== "active") throw new AppError(409, "MANUAL_PURCHASE_ACCOUNT_INACTIVE", "Conta nao esta ativa.");
  if (env.EMAIL_REQUIRE_VERIFIED && !user.emailVerifiedAt) {
    throw new AppError(409, "CONFLICT", "E-mail nao verificado.");
  }
}

export class ManualRewardPurchaseService {
  async findUser(search: string) {
    const term = search.trim();
    const user = term.includes("@")
      ? await prisma.user.findUnique({ where: { emailNormalized: normalizeEmail(term) } })
      : (await prisma.gameAccount.findUnique({
          where: { gameLogin: term },
          include: { user: true }
        }))?.user;
    if (!user) throw new AppError(404, "NOT_FOUND", "Jogador nao encontrado.");
    const account = await prisma.gameAccount.findFirst({
      where: { userId: user.id, status: "linked" },
      orderBy: { createdAt: "asc" },
      select: { gameLogin: true }
    });
    const cycle = await prisma.userRewardCycle.findFirst({
      where: { userId: user.id, status: "active" },
      select: { accumulatedUp: true, cycleNumber: true }
    });
    return {
      userId: user.id,
      name: user.name,
      email: user.email,
      status: user.status,
      emailVerified: Boolean(user.emailVerifiedAt),
      gameLogin: account?.gameLogin ?? null,
      accumulatedUp: cycle?.accumulatedUp ?? 0,
      cycleNumber: cycle?.cycleNumber ?? null
    };
  }

  async create(input: PurchaseInput) {
    const operation = resolveOperation(input);
    const { externalReference, idempotencyKey } = operation;
    const recorded = await prisma.$transaction(async (tx) => {
      // O lock por operacao serializa retries simultaneos; o UNIQUE no wallet
      // preserva a garantia mesmo se outro caminho deixar de usar o lock.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext(${operation.lockNamespace}), hashtext(${operation.lockKey}))`;
      const existing = await tx.walletTransaction.findUnique({ where: { idempotencyKey } });
      if (existing) {
        if (existing.userId !== input.userId || existing.amount !== input.amount || existing.sourceId !== externalReference) {
          throw operation.conflict();
        }
        const event = await tx.userRewardCycleProgressEvent.findUnique({
          where: { walletTransactionId: existing.id }
        });
        const audit = await tx.paymentAuditLog.findFirst({
          where: { walletTransactionId: existing.id, eventType: "ADMIN_MANUAL_REWARD_PURCHASE", success: true }
        });
        const rewardDelivery = await tx.rewardDelivery.findUnique({ where: { walletTransactionId: existing.id } });
        const gameDelivery = rewardDelivery
          ? await tx.gameDelivery.findUnique({ where: { idempotencyKey: `game-manual-purchase:${existing.id}` } })
          : null;
        if (!event || !audit || !rewardDelivery || !gameDelivery) {
          throw new AppError(409, "MANUAL_PURCHASE_INCOMPLETE", "Compra existente incompleta; requer verificacao administrativa.");
        }
        const receipt = await tx.manualRechargeAudit.findUnique({ where: { walletTransactionId: existing.id } });
        if (!receipt || receipt.gameDeliveryId !== gameDelivery.id) {
          throw new AppError(409, "MANUAL_PURCHASE_INCOMPLETE", "Comprovante de recarga ausente; requer verificacao administrativa.");
        }
        const metadata = audit.metadata && typeof audit.metadata === "object" && !Array.isArray(audit.metadata)
          ? audit.metadata : {};
        return {
          created: false,
          userId: existing.userId,
          amount: existing.amount,
          externalReference,
          gameLogin: gameDelivery.gfAccountName,
          previousAccumulatedUp: Number(metadata.previousAccumulatedUp),
          newAccumulatedUp: Number(metadata.newAccumulatedUp),
          cycleNumber: Number(metadata.cycleNumber),
          walletTransactionId: existing.id,
          rewardDeliveryId: rewardDelivery.id,
          gameDeliveryId: gameDelivery.id,
          deliveryStatus: gameDelivery.status
        };
      }

      // Duas operacoes para o mesmo usuario tambem precisam compartilhar a
      // criacao do primeiro ciclo ativo.
      await tx.$queryRaw`SELECT 1 AS locked FROM pg_advisory_xact_lock(hashtext('manual_purchase_user'), hashtext(${input.userId}))`;
      const user = await tx.user.findUnique({ where: { id: input.userId } });
      if (!user) throw new AppError(404, "NOT_FOUND", "Jogador nao encontrado.");
      assertEligible(user);
      const account = await tx.gameAccount.findFirst({
        where: { userId: user.id, status: "linked" },
        orderBy: { createdAt: "asc" },
        select: { gameLogin: true }
      });
      if (!account) throw new AppError(409, "GAME_ACCOUNT_NOT_LINKED", "Conta do jogo vinculada nao encontrada.");
      if (input.confirmationText !== account.gameLogin) {
        throw new AppError(400, "MANUAL_PURCHASE_CONFIRMATION_MISMATCH", "Confirme digitando o login exato do jogo.");
      }

      const wallet = await tx.walletTransaction.create({
        data: {
          userId: user.id,
          type: "credit_purchase",
          status: "posted",
          amount: input.amount,
          currencyType: "AP",
          sourceType: "manual_external_purchase",
          sourceId: externalReference,
          idempotencyKey,
          description: "Compra externa confirmada por operador.",
          postedAt: new Date()
        }
      });
      const rewardDelivery = await tx.rewardDelivery.create({
        data: {
          userId: user.id,
          walletTransactionId: wallet.id,
          status: "pending",
          rewardType: "AP",
          rewardAmount: input.amount,
          idempotencyKey: `reward-manual-purchase:${wallet.id}`
        }
      });
      await tx.walletTransaction.update({
        where: { id: wallet.id },
        data: { rewardDeliveryId: rewardDelivery.id }
      });
      const progress = await userRewardCycleService.addProgressFromSourceTx(tx, {
        userId: user.id,
        walletTransactionId: wallet.id,
        amountUp: input.amount,
        sourceType: "manual_external_purchase",
        // UNIQUE(source_type, source_id): usa a chave da operacao, nao a referencia humana.
        sourceId: operation.progressSourceId,
        requestInfo: input.requestInfo
      });
      if (!progress.created || progress.previousAccumulatedUp === null || progress.newAccumulatedUp === null) {
        throw new AppError(409, "MANUAL_PURCHASE_INCOMPLETE", "Evento de progresso duplicado.");
      }
      const gameDelivery = await gameDeliveryService.createManualPurchaseCreditTx(tx, {
        userId: user.id,
        walletTransactionId: wallet.id,
        rewardDeliveryId: rewardDelivery.id,
        apAmount: input.amount,
        gameLogin: account.gameLogin,
        requestInfo: input.requestInfo
      });
      await tx.manualRechargeAudit.create({
        data: {
          userId: user.id,
          gameDeliveryId: gameDelivery.id,
          walletTransactionId: wallet.id,
          gameLogin: account.gameLogin,
          email: user.email,
          rcAdded: input.amount,
          externalReference,
          status: "pending",
          performedBy: "Royal Team"
        }
      });
      await recordPaymentAudit(tx, {
        actorType: "admin_future",
        actorId: input.actorId,
        eventType: "ADMIN_MANUAL_REWARD_PURCHASE",
        entityType: "wallet_transaction",
        entityId: wallet.id,
        userId: user.id,
        walletTransactionId: wallet.id,
        rewardDeliveryId: rewardDelivery.id,
        requestInfo: input.requestInfo,
        success: true,
        metadata: {
          amount: input.amount,
          externalReference,
          operationId: operation.operationId,
          gameLogin: account.gameLogin,
          gameDeliveryId: gameDelivery.id,
          previousAccumulatedUp: progress.previousAccumulatedUp,
          newAccumulatedUp: progress.newAccumulatedUp,
          cycleNumber: progress.cycleNumber,
          deliveryStatus: gameDelivery.status
        }
      });
      return {
        created: true,
        userId: user.id,
        amount: input.amount,
        externalReference,
        gameLogin: account.gameLogin,
        previousAccumulatedUp: progress.previousAccumulatedUp,
        newAccumulatedUp: progress.newAccumulatedUp,
        cycleNumber: progress.cycleNumber,
        walletTransactionId: wallet.id,
        rewardDeliveryId: rewardDelivery.id,
        gameDeliveryId: gameDelivery.id,
        deliveryStatus: gameDelivery.status
      };
    }, { maxWait: 30_000, timeout: 30_000, isolationLevel: Prisma.TransactionIsolationLevel.ReadCommitted });

    if (!recorded.created) return { ...recorded, replay: true };
    try {
      const delivery = await gameDeliveryService.processDeliveryById(recorded.gameDeliveryId, input.requestInfo);
      return { ...recorded, replay: false, deliveryStatus: delivery?.status ?? "pending" };
    } catch {
      // A compra ja esta persistida. A fila conserva a entrega para verificacao.
      const delivery = await prisma.gameDelivery.findUnique({ where: { id: recorded.gameDeliveryId } });
      return { ...recorded, replay: false, deliveryStatus: delivery?.status ?? "pending" };
    }
  }
}

export const manualRewardPurchaseService = new ManualRewardPurchaseService();
