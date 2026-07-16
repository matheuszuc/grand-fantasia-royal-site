CREATE TABLE "daily_login_seasons" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "year" INTEGER NOT NULL,
  "month" INTEGER NOT NULL,
  "status" TEXT NOT NULL,
  "starts_at" TIMESTAMP(3) NOT NULL,
  "ends_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "daily_login_seasons_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "daily_login_seasons_month_check" CHECK ("month" BETWEEN 1 AND 12),
  CONSTRAINT "daily_login_seasons_status_check" CHECK ("status" IN ('DRAFT', 'SCHEDULED', 'ACTIVE', 'CLOSED')),
  CONSTRAINT "daily_login_seasons_window_check" CHECK ("starts_at" < "ends_at")
);

CREATE TABLE "daily_login_rewards" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "season_id" UUID NOT NULL,
  "day" INTEGER NOT NULL,
  "reward_type" TEXT NOT NULL,
  "item_id" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "daily_login_rewards_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "daily_login_rewards_day_check" CHECK ("day" BETWEEN 1 AND 30),
  CONSTRAINT "daily_login_rewards_reward_type_check" CHECK ("reward_type" IN ('ITEM')),
  CONSTRAINT "daily_login_rewards_quantity_check" CHECK ("quantity" > 0)
);

CREATE TABLE "daily_login_cycles" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "season_id" UUID NOT NULL,
  "current_day" INTEGER NOT NULL DEFAULT 0,
  "last_visit_date" DATE,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "daily_login_cycles_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "daily_login_cycles_current_day_check" CHECK ("current_day" BETWEEN 0 AND 30)
);

CREATE TABLE "daily_login_claims" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "cycle_id" UUID NOT NULL,
  "reward_id" UUID NOT NULL,
  "day" INTEGER NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'delivery_pending',
  "delivery_status" TEXT NOT NULL DEFAULT 'pending_game_integration',
  "reward_delivery_id" UUID,
  "game_delivery_id" UUID,
  "idempotency_key" TEXT,
  "claimed_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "daily_login_claims_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "daily_login_claims_day_check" CHECK ("day" BETWEEN 1 AND 30)
);

CREATE UNIQUE INDEX "daily_login_seasons_year_month_key" ON "daily_login_seasons"("year", "month");
CREATE INDEX "daily_login_seasons_status_starts_at_ends_at_idx" ON "daily_login_seasons"("status", "starts_at", "ends_at");

CREATE UNIQUE INDEX "daily_login_rewards_season_id_day_key" ON "daily_login_rewards"("season_id", "day");
CREATE INDEX "daily_login_rewards_item_id_idx" ON "daily_login_rewards"("item_id");

CREATE UNIQUE INDEX "daily_login_cycles_user_id_season_id_key" ON "daily_login_cycles"("user_id", "season_id");
CREATE INDEX "daily_login_cycles_season_id_current_day_idx" ON "daily_login_cycles"("season_id", "current_day");

CREATE UNIQUE INDEX "daily_login_claims_cycle_id_day_key" ON "daily_login_claims"("cycle_id", "day");
CREATE UNIQUE INDEX "daily_login_claims_game_delivery_id_key" ON "daily_login_claims"("game_delivery_id");
CREATE UNIQUE INDEX "daily_login_claims_idempotency_key_key" ON "daily_login_claims"("idempotency_key");
CREATE INDEX "daily_login_claims_user_id_created_at_idx" ON "daily_login_claims"("user_id", "created_at" DESC);
CREATE INDEX "daily_login_claims_reward_id_idx" ON "daily_login_claims"("reward_id");
CREATE INDEX "daily_login_claims_reward_delivery_id_idx" ON "daily_login_claims"("reward_delivery_id");
CREATE INDEX "daily_login_claims_status_created_at_idx" ON "daily_login_claims"("status", "created_at");
CREATE INDEX "daily_login_claims_delivery_status_created_at_idx" ON "daily_login_claims"("delivery_status", "created_at");

ALTER TABLE "daily_login_rewards"
  ADD CONSTRAINT "daily_login_rewards_season_id_fkey"
  FOREIGN KEY ("season_id") REFERENCES "daily_login_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_login_cycles"
  ADD CONSTRAINT "daily_login_cycles_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_login_cycles"
  ADD CONSTRAINT "daily_login_cycles_season_id_fkey"
  FOREIGN KEY ("season_id") REFERENCES "daily_login_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_login_claims"
  ADD CONSTRAINT "daily_login_claims_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_login_claims"
  ADD CONSTRAINT "daily_login_claims_cycle_id_fkey"
  FOREIGN KEY ("cycle_id") REFERENCES "daily_login_cycles"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_login_claims"
  ADD CONSTRAINT "daily_login_claims_reward_id_fkey"
  FOREIGN KEY ("reward_id") REFERENCES "daily_login_rewards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_login_claims"
  ADD CONSTRAINT "daily_login_claims_reward_delivery_id_fkey"
  FOREIGN KEY ("reward_delivery_id") REFERENCES "reward_deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "daily_login_claims"
  ADD CONSTRAINT "daily_login_claims_game_delivery_id_fkey"
  FOREIGN KEY ("game_delivery_id") REFERENCES "game_deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
