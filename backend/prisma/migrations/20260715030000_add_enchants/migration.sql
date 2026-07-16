-- Enchantments/special effects imported from C_Enchant.ini (+ T_Enchant.ini
-- translations). Items reference an enchant by id via EnchantId (C_Item index
-- 69) and ExpertEnchantId (index 71). "effects" is the list of effect lines
-- (one string per line) shown on the item detail page.

CREATE TABLE "enchants" (
  "id" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "effects" JSONB NOT NULL DEFAULT '[]',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "enchants_pkey" PRIMARY KEY ("id")
);
