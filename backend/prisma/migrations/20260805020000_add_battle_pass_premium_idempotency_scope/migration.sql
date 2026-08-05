-- The Battle Pass Premium purchase flow (battle-pass.service.ts) writes
-- idempotency keys with scope "battle_pass_premium_order_create", but this
-- value was never added to idempotency_keys_scope_check when the feature
-- was built, so every premium order creation fails with a 500 on the
-- tx.idempotencyKey.create() call.
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_scope_check";
ALTER TABLE "idempotency_keys" ADD CONSTRAINT "idempotency_keys_scope_check" CHECK ("scope" IN ('order_create', 'payment_webhook', 'reward_delivery', 'wallet_credit', 'wallet_debit', 'reward_tier_claim', 'reward_cycle_progress', 'battle_pass_premium_order_create'));
