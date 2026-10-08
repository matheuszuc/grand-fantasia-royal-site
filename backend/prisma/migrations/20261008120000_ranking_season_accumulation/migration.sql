-- Acumulo do Hall da Fama entre zeramentos da arena do jogo. Somente colunas novas,
-- com default/null: a pontuacao atual dos jogadores nao muda com a migration.
ALTER TABLE "ranking_season_baselines"
  ADD COLUMN "carried_win_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "carried_lose_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "carried_mvp_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "carried_quit_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "last_seen_win_count" INTEGER,
  ADD COLUMN "last_seen_lose_count" INTEGER,
  ADD COLUMN "last_seen_mvp_count" INTEGER,
  ADD COLUMN "last_seen_quit_count" INTEGER,
  ADD COLUMN "last_seen_at" TIMESTAMP(3);
