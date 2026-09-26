CREATE TABLE "manual_recharge_audits" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "game_delivery_id" UUID NOT NULL,
  "wallet_transaction_id" UUID NOT NULL,
  "game_login" TEXT NOT NULL,
  "email" TEXT NOT NULL,
  "rc_before" INTEGER,
  "rc_added" INTEGER NOT NULL,
  "rc_after" INTEGER,
  "external_reference" TEXT NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'pending',
  "performed_by" TEXT NOT NULL DEFAULT 'Royal Team',
  "delivered_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "manual_recharge_audits_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "manual_recharge_audits_balance_check" CHECK (
    ("status" = 'delivered' AND "rc_before" IS NOT NULL AND "rc_after" = "rc_before" + "rc_added" AND "delivered_at" IS NOT NULL)
    OR ("status" <> 'delivered' AND "rc_before" IS NULL AND "rc_after" IS NULL AND "delivered_at" IS NULL)
  ),
  CONSTRAINT "manual_recharge_audits_status_check" CHECK ("status" IN ('pending', 'processing', 'delivered', 'failed', 'unknown_external_outcome'))
);
CREATE UNIQUE INDEX "manual_recharge_audits_game_delivery_id_key" ON "manual_recharge_audits"("game_delivery_id");
CREATE UNIQUE INDEX "manual_recharge_audits_wallet_transaction_id_key" ON "manual_recharge_audits"("wallet_transaction_id");
CREATE INDEX "manual_recharge_audits_created_at_idx" ON "manual_recharge_audits"("created_at" DESC);
CREATE INDEX "manual_recharge_audits_game_login_idx" ON "manual_recharge_audits"("game_login");
CREATE INDEX "manual_recharge_audits_email_idx" ON "manual_recharge_audits"("email");
ALTER TABLE "manual_recharge_audits" ADD CONSTRAINT "manual_recharge_audits_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "manual_recharge_audits" ADD CONSTRAINT "manual_recharge_audits_game_delivery_id_fkey" FOREIGN KEY ("game_delivery_id") REFERENCES "game_deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "manual_recharge_audits" ADD CONSTRAINT "manual_recharge_audits_wallet_transaction_id_fkey" FOREIGN KEY ("wallet_transaction_id") REFERENCES "wallet_transactions"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
