-- Snapshot do estado de missoes elegiveis do Passe de Batalha, lido do banco do
-- jogo via a funcao somente-leitura public.mission_get. Substitui o webhook do
-- antigo processo externo gf-mission-watcher.
CREATE TABLE "mission_state_baselines" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "user_id" UUID NOT NULL,
  "player_id" INTEGER NOT NULL,
  "mission_id" INTEGER NOT NULL,
  "last_value" INTEGER NOT NULL,
  "last_result" TEXT NOT NULL,
  "completion_count" INTEGER NOT NULL DEFAULT 0,
  "last_checked_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "mission_state_baselines_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "mission_state_baselines_player_id_mission_id_key"
  ON "mission_state_baselines"("player_id", "mission_id");
CREATE INDEX "mission_state_baselines_user_id_idx"
  ON "mission_state_baselines"("user_id");

ALTER TABLE "mission_state_baselines"
  ADD CONSTRAINT "mission_state_baselines_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
