CREATE TABLE "items" (
  "id" INTEGER NOT NULL,
  "source" TEXT NOT NULL DEFAULT 'item',
  "icon_name" TEXT NOT NULL,
  "name_raw" TEXT NOT NULL,
  "name" TEXT NOT NULL,
  "description" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "items_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "items_source_name_idx" ON "items"("source", "name");
CREATE INDEX "items_name_idx" ON "items"("name");
CREATE INDEX "items_name_raw_idx" ON "items"("name_raw");
