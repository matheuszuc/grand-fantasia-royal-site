CREATE TABLE "battle_pass_progress" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "season_id" UUID NOT NULL,
    "current_xp" INTEGER NOT NULL DEFAULT 0,
    "current_level" INTEGER NOT NULL DEFAULT 1,
    "daily_xp" INTEGER NOT NULL DEFAULT 0,
    "daily_xp_date" DATE,
    "started_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "battle_pass_progress_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "battle_pass_xp_events" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "season_id" UUID NOT NULL,
    "source" TEXT NOT NULL,
    "source_reference" TEXT NOT NULL,
    "xp_amount" INTEGER NOT NULL,
    "earned_date" DATE NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "battle_pass_xp_events_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "battle_pass_entitlements" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "season_id" UUID NOT NULL,
    "status" TEXT NOT NULL DEFAULT 'INACTIVE',
    "order_id" UUID,
    "activated_at" TIMESTAMP(3),
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "battle_pass_entitlements_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "battle_pass_claims" (
    "id" UUID NOT NULL,
    "user_id" UUID NOT NULL,
    "season_id" UUID NOT NULL,
    "reward_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "track" TEXT NOT NULL,
    "reward_delivery_id" UUID,
    "game_delivery_id" UUID,
    "claimed_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "battle_pass_claims_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "battle_pass_progress_user_id_season_id_key" ON "battle_pass_progress"("user_id", "season_id");
CREATE INDEX "battle_pass_progress_season_id_current_level_idx" ON "battle_pass_progress"("season_id", "current_level");

CREATE UNIQUE INDEX "battle_pass_xp_events_season_id_user_id_source_source_refer_key" ON "battle_pass_xp_events"("season_id", "user_id", "source", "source_reference");
CREATE INDEX "battle_pass_xp_events_user_id_created_at_idx" ON "battle_pass_xp_events"("user_id", "created_at" DESC);
CREATE INDEX "battle_pass_xp_events_season_id_earned_date_idx" ON "battle_pass_xp_events"("season_id", "earned_date");

CREATE UNIQUE INDEX "battle_pass_entitlements_user_id_season_id_key" ON "battle_pass_entitlements"("user_id", "season_id");
CREATE INDEX "battle_pass_entitlements_season_id_status_idx" ON "battle_pass_entitlements"("season_id", "status");
CREATE INDEX "battle_pass_entitlements_order_id_idx" ON "battle_pass_entitlements"("order_id");

CREATE UNIQUE INDEX "battle_pass_claims_game_delivery_id_key" ON "battle_pass_claims"("game_delivery_id");
CREATE UNIQUE INDEX "battle_pass_claims_user_id_season_id_level_track_key" ON "battle_pass_claims"("user_id", "season_id", "level", "track");
CREATE INDEX "battle_pass_claims_season_id_level_track_idx" ON "battle_pass_claims"("season_id", "level", "track");
CREATE INDEX "battle_pass_claims_reward_id_idx" ON "battle_pass_claims"("reward_id");
CREATE INDEX "battle_pass_claims_reward_delivery_id_idx" ON "battle_pass_claims"("reward_delivery_id");

ALTER TABLE "battle_pass_progress" ADD CONSTRAINT "battle_pass_progress_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_progress" ADD CONSTRAINT "battle_pass_progress_season_id_fkey"
FOREIGN KEY ("season_id") REFERENCES "battle_pass_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_xp_events" ADD CONSTRAINT "battle_pass_xp_events_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_xp_events" ADD CONSTRAINT "battle_pass_xp_events_season_id_fkey"
FOREIGN KEY ("season_id") REFERENCES "battle_pass_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_entitlements" ADD CONSTRAINT "battle_pass_entitlements_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_entitlements" ADD CONSTRAINT "battle_pass_entitlements_season_id_fkey"
FOREIGN KEY ("season_id") REFERENCES "battle_pass_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_entitlements" ADD CONSTRAINT "battle_pass_entitlements_order_id_fkey"
FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_claims" ADD CONSTRAINT "battle_pass_claims_user_id_fkey"
FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_claims" ADD CONSTRAINT "battle_pass_claims_season_id_fkey"
FOREIGN KEY ("season_id") REFERENCES "battle_pass_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_claims" ADD CONSTRAINT "battle_pass_claims_reward_id_fkey"
FOREIGN KEY ("reward_id") REFERENCES "battle_pass_rewards"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_claims" ADD CONSTRAINT "battle_pass_claims_reward_delivery_id_fkey"
FOREIGN KEY ("reward_delivery_id") REFERENCES "reward_deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

ALTER TABLE "battle_pass_claims" ADD CONSTRAINT "battle_pass_claims_game_delivery_id_fkey"
FOREIGN KEY ("game_delivery_id") REFERENCES "game_deliveries"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
