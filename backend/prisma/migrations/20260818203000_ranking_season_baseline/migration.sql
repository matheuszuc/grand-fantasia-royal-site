CREATE TABLE "ranking_season_baselines" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "character_id" INTEGER NOT NULL,
  "win_count" INTEGER NOT NULL DEFAULT 0,
  "lose_count" INTEGER NOT NULL DEFAULT 0,
  "mvp_count" INTEGER NOT NULL DEFAULT 0,
  "quit_count" INTEGER NOT NULL DEFAULT 0,
  "season_started_at" TIMESTAMP(3) NOT NULL,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "ranking_season_baselines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "ranking_season_baselines_character_id_key"
  ON "ranking_season_baselines"("character_id");
CREATE INDEX "ranking_season_baselines_season_started_at_idx"
  ON "ranking_season_baselines"("season_started_at");

CREATE TABLE "ranking_season_history" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "period_start" TIMESTAMP(3) NOT NULL,
  "period_end" TIMESTAMP(3) NOT NULL,
  "snapshot" JSONB NOT NULL,
  "source" TEXT NOT NULL,
  "initiated_by" TEXT,
  "saved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  CONSTRAINT "ranking_season_history_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ranking_season_history_saved_at_idx"
  ON "ranking_season_history"("saved_at");
