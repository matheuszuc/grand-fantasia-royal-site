CREATE TABLE "account_ownership_transfers" (
  "id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "old_email" TEXT NOT NULL,
  "new_email" TEXT NOT NULL,
  "admin_id" UUID,
  "ticket" TEXT NOT NULL,
  "note" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "account_ownership_transfers_pkey" PRIMARY KEY ("id")
);
CREATE INDEX "account_ownership_transfers_user_id_created_at_idx" ON "account_ownership_transfers"("user_id", "created_at");
CREATE INDEX "account_ownership_transfers_admin_id_idx" ON "account_ownership_transfers"("admin_id");
ALTER TABLE "account_ownership_transfers" ADD CONSTRAINT "account_ownership_transfers_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "account_ownership_transfers" ADD CONSTRAINT "account_ownership_transfers_admin_id_fkey" FOREIGN KEY ("admin_id") REFERENCES "users"("id") ON DELETE SET NULL ON UPDATE CASCADE;
