-- Adiciona "delivered_manual" ao CHECK de delivery_status em user_reward_tier_claims.
-- Valor gravado pela reconciliacao manual (adminGrantTier -> createReconciliationClaimTx),
-- que marca o claim como entregue por fora sem disparar GameDelivery. O CHECK original
-- (migration 20260603010000) nao incluia esse valor. PostgreSQL nao permite alterar um
-- CHECK in-place, entao dropamos e recriamos com o valor adicional.
ALTER TABLE "user_reward_tier_claims"
  DROP CONSTRAINT "urt_claims_delivery_status_check";

ALTER TABLE "user_reward_tier_claims"
  ADD CONSTRAINT "urt_claims_delivery_status_check" CHECK (
    "delivery_status" = ANY (ARRAY[
      'pending_game_integration',
      'pending',
      'processing',
      'delivered',
      'failed',
      'cancelled',
      'delivered_manual'
    ])
  );
