-- Generic "where to obtain" sources, populated from several reward .ini files
-- (family_tree, beasts_tower, activity, festival, rank_award, star_reward,
-- mentorship, lottery). item_id is a loose reference to "items" (no FK).
-- One row per (item occurrence in a source); raw_fields keeps the source record.

CREATE TABLE "item_sources" (
  "id" SERIAL NOT NULL,
  "item_id" INTEGER NOT NULL,
  "source_type" TEXT NOT NULL,
  "source_name" TEXT,
  "quantity" INTEGER,
  "raw_fields" JSONB,

  CONSTRAINT "item_sources_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "item_sources_item_id_idx" ON "item_sources"("item_id");
CREATE INDEX "item_sources_source_type_idx" ON "item_sources"("source_type");
