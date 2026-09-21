-- Fotografias privadas para acompanhamento administrativo. Elas sao isoladas do
-- historico oficial de seasons e dos baselines usados pelo ranking publico.
CREATE TABLE "ranking_admin_snapshots" (
    "id" UUID NOT NULL,
    "captured_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "captured_by" TEXT,
    "season_started_at" TIMESTAMP(3),
    "player_count" INTEGER NOT NULL,
    "ranking" JSONB NOT NULL,

    CONSTRAINT "ranking_admin_snapshots_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "ranking_admin_snapshots_captured_at_idx"
ON "ranking_admin_snapshots"("captured_at");
