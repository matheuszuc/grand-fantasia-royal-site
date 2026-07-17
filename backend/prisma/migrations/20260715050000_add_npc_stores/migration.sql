-- NPC stores imported from C_Store.ini. Each store sells a list of items
-- (loose references to "items"; the .ini name is kept as a fallback label).
-- The file has no NPC name/location, so only "sold by an NPC" is derivable.

CREATE TABLE "npc_stores" (
  "id" INTEGER NOT NULL,
  "raw_fields" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "npc_stores_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "npc_store_items" (
  "id" SERIAL NOT NULL,
  "store_id" INTEGER NOT NULL,
  "item_id" INTEGER NOT NULL,
  "name" TEXT,

  CONSTRAINT "npc_store_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "npc_store_items_store_id_fkey" FOREIGN KEY ("store_id")
    REFERENCES "npc_stores"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "npc_store_items_store_id_idx" ON "npc_store_items"("store_id");
CREATE INDEX "npc_store_items_item_id_idx" ON "npc_store_items"("item_id");
