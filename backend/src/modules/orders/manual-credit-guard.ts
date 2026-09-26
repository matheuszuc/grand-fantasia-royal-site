import type { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { BATTLE_PASS_PREMIUM_REWARD_TYPE } from "../battle-pass/battle-pass.logic.js";

// Trava compartilhada contra AP em dobro. Um pedido cujo AP ja foi creditado a mao
// (auditoria ADMIN_GAME_CREDIT_AP) NAO pode ser aprovado por nenhum caminho que crie
// GameDelivery CREDIT_AP: webhook, polling do usuario, cron ou reconciliacao normal.
// So a reconciliacao manual (que consome a auditoria) ou um reconhecimento explicito
// do operador libera o pedido.

export const MANUAL_CREDIT_AUDIT_EVENT = "ADMIN_GAME_CREDIT_AP";
// Linha em idempotency_keys (unique scope+key, expiresAt null = nunca expurgada) que
// amarra uma auditoria de credito manual a um unico pedido.
export const MANUAL_CREDIT_CLAIM_SCOPE = "manual_credit_audit_claim";
export const MANUAL_CREDIT_BLOCK_REASON = "manual_credit_candidate_exists";

export type ManualCreditCandidate = {
  auditId: string;
  accountName: string;
  apAmount: number;
  createdAt: Date;
  matchesRewardAmount: boolean;
  claimedByOrderId: string | null;
};

type GuardOrder = { id: string; userId: string; createdAt: Date; rewardAmount: number; rewardType: string };

function readObject(value: Prisma.JsonValue | null | undefined): Record<string, unknown> {
  return value && typeof value === "object" && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

export function normalizeLogin(value: unknown) {
  return typeof value === "string" ? value.trim().toLowerCase() : "";
}

// Auditorias ADMIN_GAME_CREDIT_AP bem-sucedidas para a conta GF vinculada ao dono do
// pedido, criadas depois do pedido. Somente leitura.
export async function listManualCreditCandidatesForOrder(order: GuardOrder) {
  const link = await prisma.gameAccount.findFirst({
    where: { userId: order.userId, status: "linked" },
    select: { gameLogin: true }
  });
  if (!link) return { gameLogin: null, candidates: [] as ManualCreditCandidate[] };

  const audits = await prisma.paymentAuditLog.findMany({
    where: { eventType: MANUAL_CREDIT_AUDIT_EVENT, success: true, createdAt: { gte: order.createdAt } },
    orderBy: { createdAt: "asc" },
    take: 500
  });
  const matching = audits.filter((audit) => normalizeLogin(readObject(audit.metadata).accountName) === normalizeLogin(link.gameLogin));
  const claims = matching.length > 0
    ? await prisma.idempotencyKey.findMany({
        where: { scope: MANUAL_CREDIT_CLAIM_SCOPE, key: { in: matching.map((audit) => audit.id) } }
      })
    : [];
  const claimByAudit = new Map(claims.map((claim) => [claim.key, readObject(claim.responseBody).orderId]));

  return {
    gameLogin: link.gameLogin,
    candidates: matching.map((audit): ManualCreditCandidate => {
      const metadata = readObject(audit.metadata);
      const apAmount = typeof metadata.apAmount === "number" ? metadata.apAmount : 0;
      const claimedBy = claimByAudit.get(audit.id);
      return {
        auditId: audit.id,
        accountName: String(metadata.accountName ?? ""),
        apAmount,
        createdAt: audit.createdAt,
        matchesRewardAmount: apAmount === order.rewardAmount,
        claimedByOrderId: typeof claimedBy === "string" ? claimedBy : null
      };
    })
  };
}

// IDs de creditos manuais compativeis (mesmo AP, nao consumidos) ainda nao reconhecidos.
// Vazio => o pedido pode seguir o fluxo normal de entrega.
export async function findBlockingManualCredits(order: GuardOrder, acknowledgedAuditIds: string[] = []) {
  if (order.rewardType === BATTLE_PASS_PREMIUM_REWARD_TYPE) return [];
  const { candidates } = await listManualCreditCandidatesForOrder(order);
  return candidates
    .filter((candidate) => candidate.matchesRewardAmount && !candidate.claimedByOrderId && !acknowledgedAuditIds.includes(candidate.auditId))
    .map((candidate) => candidate.auditId);
}
