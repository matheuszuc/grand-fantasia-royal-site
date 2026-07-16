-- Expand the codex "items" table with decoded stats from C_Item.ini / C_ItemMall.ini.
-- All new columns are nullable: an empty field in the .ini maps to NULL, never 0.
-- "raw_fields" keeps the full cleaned 93-field array so undecoded fields can be
-- mapped later without re-importing.

ALTER TABLE "items"
  ADD COLUMN "item_type"          INTEGER,
  ADD COLUMN "equip_type"         INTEGER,
  ADD COLUMN "restrict_level"     INTEGER,
  ADD COLUMN "restrict_class_raw" TEXT,
  ADD COLUMN "item_quality"       INTEGER,
  ADD COLUMN "str"                INTEGER,
  ADD COLUMN "con"                INTEGER,
  ADD COLUMN "int"                INTEGER,
  ADD COLUMN "vol"                INTEGER,
  ADD COLUMN "dex"                INTEGER,
  ADD COLUMN "max_hp"             INTEGER,
  ADD COLUMN "max_mp"             INTEGER,
  ADD COLUMN "attack"             INTEGER,
  ADD COLUMN "physico_defence"    INTEGER,
  ADD COLUMN "magic_damage"       INTEGER,
  ADD COLUMN "magic_defence"      INTEGER,
  ADD COLUMN "hit_rate"           INTEGER,
  ADD COLUMN "dodge_rate"         INTEGER,
  ADD COLUMN "attack_range"       INTEGER,
  ADD COLUMN "attack_speed"       INTEGER,
  ADD COLUMN "max_durability"     INTEGER,
  ADD COLUMN "max_stack"          INTEGER,
  ADD COLUMN "sys_price"          INTEGER,
  ADD COLUMN "elf_skill_id"       INTEGER,
  ADD COLUMN "raw_fields"         JSONB;

-- Category / rarity navigation and filtering.
CREATE INDEX "items_item_type_idx" ON "items"("item_type");
CREATE INDEX "items_source_item_type_idx" ON "items"("source", "item_type");
