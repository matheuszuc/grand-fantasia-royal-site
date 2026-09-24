import type { Prisma } from "@prisma/client";

// Lock transacional (pg_advisory_xact_lock) por conta+temporada do Passe Premium.
// Serializa, entre todas as instancias do backend, a decisao de criar/reaproveitar
// uma cobranca e a concessao do entitlement, sem depender de estado em memoria.
// E liberado automaticamente no commit/rollback da transacao.
export async function lockBattlePassPremiumPurchaseTx(
  tx: Prisma.TransactionClient,
  userId: string,
  seasonId: string
) {
  const lockKey = `battle_pass_premium:${userId}:${seasonId}`;
  await tx.$queryRaw`SELECT 1 AS locked FROM (SELECT pg_advisory_xact_lock(hashtextextended(${lockKey}, 0))) AS premium_lock`;
}
