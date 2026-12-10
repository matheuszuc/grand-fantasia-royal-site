import type { Prisma } from "@prisma/client";

import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { LEGACY_BATTLE_PASS_PREMIUM_REWARD_TYPE } from "./legacy-reward-types.js";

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

// Lock transacional por conta GF (login normalizado), compartilhado entre o credito
// manual de AP (POST /admin/game/credit-ap) e a aprovacao de pedido que entrega AP.
// Serializa "creditar a mao" com "aprovar e criar CREDIT_AP": quem chega depois ve o
// que o outro gravou, entao os dois nunca somam AP para o mesmo pedido.
export async function lockManualCreditAccount(tx: Prisma.TransactionClient, gameLogin: string) {
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtext('manual_credit_ap'), hashtext(${normalizeLogin(gameLogin)}))) AS manual_credit_lock`;
}

type GuardClient = Pick<Prisma.TransactionClient, "gameAccount" | "idempotencyKey" | "$queryRaw">;

// Auditorias ADMIN_GAME_CREDIT_AP bem-sucedidas para a conta GF vinculada ao dono do
// pedido, criadas depois do pedido. Somente leitura. A conta e filtrada no SQL e sem
// limite de linhas: antes um take:500 sobre TODAS as contas, filtrado em memoria,
// deixava de enxergar o credito do dono apos 500 creditos de outras contas (fail open).
export async function listManualCreditCandidatesForOrder(order: GuardOrder, client: GuardClient = prisma) {
  const link = await client.gameAccount.findFirst({
    where: { userId: order.userId, status: "linked" },
    select: { gameLogin: true }
  });
  if (!link) return { gameLogin: null, candidates: [] as ManualCreditCandidate[] };

  // lower(btrim()) espelha normalizeLogin (accountName ja chega trimado pelo schema da
  // rota de credito). Usa o indice de event_type; nenhum limite arbitrario de linhas.
  const matching = await client.$queryRaw<Array<{ id: string; metadata: Prisma.JsonValue; createdAt: Date }>>`
    SELECT "id", "metadata", "created_at" AS "createdAt"
    FROM "payment_audit_logs"
    WHERE "event_type" = ${MANUAL_CREDIT_AUDIT_EVENT}
      AND "success" = true
      AND "created_at" >= ${order.createdAt}
      AND lower(btrim("metadata"->>'accountName')) = ${normalizeLogin(link.gameLogin)}
    ORDER BY "created_at" ASC, "id" ASC`;
  const claims = matching.length > 0
    ? await client.idempotencyKey.findMany({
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
export async function findBlockingManualCredits(order: GuardOrder, acknowledgedAuditIds: string[] = [], client: GuardClient = prisma) {
  if (order.rewardType === LEGACY_BATTLE_PASS_PREMIUM_REWARD_TYPE) return [];
  const { candidates } = await listManualCreditCandidatesForOrder(order, client);
  return candidates
    .filter((candidate) => candidate.matchesRewardAmount && !candidate.claimedByOrderId && !acknowledgedAuditIds.includes(candidate.auditId))
    .map((candidate) => candidate.auditId);
}

// Aprovacao recusada pela trava (checagem dentro da transacao). Fail closed: nada e
// aprovado nem entregue; o operador reconcilia pela rota manual.
export class ManualCreditBlockedError extends AppError {
  constructor(public readonly auditIds: string[]) {
    super(409, "CONFLICT", "Existe credito manual de AP compativel com este pedido; aprovacao bloqueada.");
  }
}
