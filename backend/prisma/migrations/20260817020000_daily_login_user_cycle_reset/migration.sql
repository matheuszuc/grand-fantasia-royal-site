ALTER TABLE "daily_login_cycles"
  ADD COLUMN "cycle_number" INTEGER NOT NULL DEFAULT 1,
  ADD COLUMN "completed_at" TIMESTAMP(3);

DROP INDEX "daily_login_cycles_user_id_season_id_key";

CREATE UNIQUE INDEX "daily_login_cycles_user_id_season_id_cycle_number_key"
  ON "daily_login_cycles"("user_id", "season_id", "cycle_number");

CREATE UNIQUE INDEX "daily_login_cycles_one_active_per_user_season_key"
  ON "daily_login_cycles"("user_id", "season_id")
  WHERE "completed_at" IS NULL;

CREATE INDEX "daily_login_cycles_user_id_season_id_completed_at_idx"
  ON "daily_login_cycles"("user_id", "season_id", "completed_at");
