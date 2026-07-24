ALTER TABLE "payments"
  ADD COLUMN "provider_txid" TEXT,
  ADD COLUMN "provider_location_id" TEXT,
  ADD COLUMN "pix_copy_paste" TEXT,
  ADD COLUMN "qr_code_data" TEXT,
  ADD COLUMN "expires_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "payments_provider_txid_key" ON "payments"("provider_txid");
CREATE INDEX "payments_provider_provider_payment_id_idx" ON "payments"("provider", "provider_payment_id");
