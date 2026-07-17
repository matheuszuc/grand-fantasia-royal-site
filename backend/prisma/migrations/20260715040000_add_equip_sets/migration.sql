-- Equipment sets imported from C_EquipSet.ini. A set has a name and a list of
-- member item ids (loose references to "items", like craft_ingredients).

CREATE TABLE "equip_sets" (
  "id" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "raw_fields" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "equip_sets_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "equip_set_items" (
  "id" SERIAL NOT NULL,
  "set_id" INTEGER NOT NULL,
  "item_id" INTEGER NOT NULL,

  CONSTRAINT "equip_set_items_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "equip_set_items_set_id_fkey" FOREIGN KEY ("set_id")
    REFERENCES "equip_sets"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "equip_set_items_set_id_idx" ON "equip_set_items"("set_id");
CREATE INDEX "equip_set_items_item_id_idx" ON "equip_set_items"("item_id");
