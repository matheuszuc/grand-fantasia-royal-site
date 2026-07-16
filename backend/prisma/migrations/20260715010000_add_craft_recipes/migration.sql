-- Elf-companion combine recipes imported from C_ElfCombine.ini.
-- This is a game-specific "combine via Elf companion" system (involving the
-- companion's mood/familiarity mechanics), NOT generic item crafting.
--
-- output_item_id and craft_ingredients.item_id are LOOSE references to "items"
-- (no FK), so a recipe/ingredient can point at an item id that has not been
-- imported yet without breaking. Only recipe_id -> craft_recipes.id is enforced.

CREATE TABLE "craft_recipes" (
  "id" INTEGER NOT NULL,
  "output_item_id" INTEGER NOT NULL,
  "gold_cost" INTEGER,
  "raw_fields" JSONB,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "craft_recipes_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "craft_recipes_output_item_id_idx" ON "craft_recipes"("output_item_id");

CREATE TABLE "craft_ingredients" (
  "id" SERIAL NOT NULL,
  "recipe_id" INTEGER NOT NULL,
  "item_id" INTEGER NOT NULL,
  "quantity" INTEGER,

  CONSTRAINT "craft_ingredients_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "craft_ingredients_recipe_id_fkey" FOREIGN KEY ("recipe_id")
    REFERENCES "craft_recipes"("id") ON DELETE CASCADE ON UPDATE CASCADE
);

CREATE INDEX "craft_ingredients_recipe_id_idx" ON "craft_ingredients"("recipe_id");
CREATE INDEX "craft_ingredients_item_id_idx" ON "craft_ingredients"("item_id");
