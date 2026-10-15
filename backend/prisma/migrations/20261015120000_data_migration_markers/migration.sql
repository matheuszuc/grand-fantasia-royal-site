-- Marcadores de correcoes de dados executadas uma unica vez pela aplicacao.
CREATE TABLE "data_migration_markers" (
    "key" TEXT NOT NULL,
    "applied_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "details" JSONB,

    CONSTRAINT "data_migration_markers_pkey" PRIMARY KEY ("key")
);
