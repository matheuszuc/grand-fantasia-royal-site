-- Permite que entregas cujo efeito no banco GF nao pode ser retentado com seguranca
-- aguardem reconciliacao manual sem bloquear o processador da fila.
ALTER TABLE "game_deliveries"
  DROP CONSTRAINT "game_deliveries_status_check";

ALTER TABLE "game_deliveries"
  ADD CONSTRAINT "game_deliveries_status_check" CHECK (
    "status" IN (
      'pending',
      'processing',
      'delivered',
      'failed',
      'skipped',
      'unknown_external_outcome'
    )
  );

-- Reutiliza a tabela central de idempotencia para as escritas economicas da
-- ferramenta administrativa, em vez de introduzir um mecanismo paralelo.
ALTER TABLE "idempotency_keys"
  DROP CONSTRAINT "idempotency_keys_scope_check";

ALTER TABLE "idempotency_keys"
  ADD CONSTRAINT "idempotency_keys_scope_check" CHECK (
    "scope" IN (
      'order_create',
      'payment_webhook',
      'reward_delivery',
      'wallet_credit',
      'wallet_debit',
      'reward_tier_claim',
      'reward_cycle_progress',
      'battle_pass_premium_order_create',
      'admin_game_action'
    )
  );
