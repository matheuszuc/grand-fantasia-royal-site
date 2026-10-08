-- join_count bruto do jogo para detectar zeramento sem usar quit (derivado). O backfill
-- reconstroi join = quit + win + lose, exatamente o que o calculo anterior assumia, entao a
-- pontuacao exibida nao muda. Linhas com carried indevido sao reparadas a parte.
ALTER TABLE "ranking_season_baselines"
  ADD COLUMN "join_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "carried_join_count" INTEGER NOT NULL DEFAULT 0,
  ADD COLUMN "last_seen_join_count" INTEGER;

UPDATE "ranking_season_baselines" SET
  "join_count" = "quit_count" + "win_count" + "lose_count",
  "carried_join_count" = "carried_quit_count" + "carried_win_count" + "carried_lose_count",
  "last_seen_join_count" = CASE WHEN "last_seen_win_count" IS NULL THEN NULL
    ELSE COALESCE("last_seen_quit_count", 0) + "last_seen_win_count" + COALESCE("last_seen_lose_count", 0) END;
