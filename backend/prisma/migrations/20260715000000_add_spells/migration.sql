-- Spells/talents imported from T_Spell.ini. Used to resolve an item's
-- elf_skill_id into a human-readable talent name on the item detail page.

CREATE TABLE "spells" (
  "id" INTEGER NOT NULL,
  "name" TEXT NOT NULL,
  "category" TEXT,
  "description" TEXT,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,

  CONSTRAINT "spells_pkey" PRIMARY KEY ("id")
);

CREATE INDEX "spells_name_idx" ON "spells"("name");
