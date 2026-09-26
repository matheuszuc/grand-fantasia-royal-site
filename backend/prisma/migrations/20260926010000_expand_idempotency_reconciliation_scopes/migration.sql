-- Expand the idempotency scope allowlist for reconciliation jobs and manual Woovi recovery.
--
-- Production hit a CHECK violation when reconcile-manual-delivery tried to reserve
-- scope "manual_credit_audit_claim". The current Battle Pass premium reconciler also
-- uses "job_lease" and "battle_pass_premium_reconcile", and the Woovi fallback PR uses
-- "woovi_payment_reconcile". Keep all currently allowed scopes and add these four.
ALTER TABLE "idempotency_keys" DROP CONSTRAINT "idempotency_keys_scope_check";

ALTER TABLE "idempotency_keys"
ADD CONSTRAINT "idempotency_keys_scope_check"
CHECK (
  "scope" IN (
    'order_create',
    'payment_webhook',
    'reward_delivery',
    'wallet_credit',
    'wallet_debit',
    'reward_tier_claim',
    'reward_cycle_progress',
    'battle_pass_premium_order_create',
    'admin_game_action',
    'manual_credit_audit_claim',
    'job_lease',
    'battle_pass_premium_reconcile',
    'woovi_payment_reconcile'
  )
);
