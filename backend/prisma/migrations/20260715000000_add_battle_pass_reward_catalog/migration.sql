-- Catalogo mensal administrativo do Passe de Batalha. Nao cria progresso, claims
-- nem entregas de jogo; esses dominios serao introduzidos em migracoes futuras.
CREATE TABLE "battle_pass_seasons" (
    "id" UUID NOT NULL,
    "year" INTEGER NOT NULL,
    "month" INTEGER NOT NULL,
    "status" TEXT NOT NULL,
    "starts_at" TIMESTAMP(3) NOT NULL,
    "ends_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "battle_pass_seasons_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "battle_pass_rewards" (
    "id" UUID NOT NULL,
    "season_id" UUID NOT NULL,
    "level" INTEGER NOT NULL,
    "track" TEXT NOT NULL,
    "reward_type" TEXT NOT NULL,
    "item_id" INTEGER NOT NULL,
    "quantity" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "battle_pass_rewards_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "battle_pass_seasons_year_month_key" ON "battle_pass_seasons"("year", "month");
CREATE INDEX "battle_pass_seasons_status_starts_at_ends_at_idx" ON "battle_pass_seasons"("status", "starts_at", "ends_at");
CREATE UNIQUE INDEX "battle_pass_rewards_season_id_level_track_key" ON "battle_pass_rewards"("season_id", "level", "track");
CREATE INDEX "battle_pass_rewards_season_id_track_level_idx" ON "battle_pass_rewards"("season_id", "track", "level");

ALTER TABLE "battle_pass_rewards" ADD CONSTRAINT "battle_pass_rewards_season_id_fkey"
FOREIGN KEY ("season_id") REFERENCES "battle_pass_seasons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
