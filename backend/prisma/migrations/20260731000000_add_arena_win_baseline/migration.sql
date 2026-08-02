-- Baseline mensal de vitorias de Arena por usuario do site. Fonte de win_count e
-- gf_gs.battlefield_career (somente leitura). A rotina periodica interna calcula
-- vitorias_novas = win_count_atual - baseline_win_count e concede 1 bloco de progresso
-- do Passe de Batalha a cada winsPerBlock (padrao 5) vitorias novas dentro do mes.
CREATE TABLE "arena_win_baselines" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "year" INTEGER NOT NULL,
  "month" INTEGER NOT NULL,
  "baseline_win_count" INTEGER NOT NULL,
  "blocks_granted" INTEGER NOT NULL DEFAULT 0,
  "last_checked_win_count" INTEGER,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "arena_win_baselines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "arena_win_baselines_user_id_year_month_key"
  ON "arena_win_baselines" ("user_id", "year", "month");

CREATE INDEX "arena_win_baselines_year_month_idx"
  ON "arena_win_baselines" ("year", "month");

ALTER TABLE "arena_win_baselines"
  ADD CONSTRAINT "arena_win_baselines_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
