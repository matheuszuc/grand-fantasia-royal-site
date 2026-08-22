ALTER TABLE "admin_api_keys" ADD COLUMN "expires_at" TIMESTAMP(3);
CREATE INDEX "admin_api_keys_expires_at_idx" ON "admin_api_keys"("expires_at");

CREATE TABLE "security_event_write_buckets" (
  "event_type" TEXT NOT NULL,
  "ip_hash" TEXT NOT NULL,
  "bucket_start" TIMESTAMP(3) NOT NULL,
  "event_count" INTEGER NOT NULL DEFAULT 0,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "security_event_write_buckets_pkey" PRIMARY KEY ("event_type", "ip_hash", "bucket_start"),
  CONSTRAINT "security_event_write_buckets_event_count_check" CHECK ("event_count" >= 0)
);

CREATE INDEX "security_event_write_buckets_bucket_start_idx"
  ON "security_event_write_buckets"("bucket_start");
