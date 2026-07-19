CREATE TABLE "reward_tier_options" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "reward_tier_id" UUID NOT NULL,
  "option_key" TEXT NOT NULL,
  "label" TEXT NOT NULL,
  "box_item_id" INTEGER NOT NULL,
  "is_active" BOOLEAN NOT NULL DEFAULT true,
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "reward_tier_options_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reward_tier_options_box_item_id_check" CHECK ("box_item_id" > 0),
  CONSTRAINT "reward_tier_options_display_order_check" CHECK ("display_order" >= 0)
);

CREATE TABLE "reward_option_contents" (
  "id" UUID NOT NULL DEFAULT gen_random_uuid(),
  "reward_option_id" UUID NOT NULL,
  "item_id" INTEGER NOT NULL,
  "quantity" INTEGER NOT NULL DEFAULT 1,
  "display_order" INTEGER NOT NULL DEFAULT 0,
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

  CONSTRAINT "reward_option_contents_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "reward_option_contents_item_id_check" CHECK ("item_id" > 0),
  CONSTRAINT "reward_option_contents_quantity_check" CHECK ("quantity" > 0),
  CONSTRAINT "reward_option_contents_display_order_check" CHECK ("display_order" >= 0)
);

ALTER TABLE "user_reward_tier_claims"
  ADD COLUMN "reward_option_id" UUID,
  ADD COLUMN "reward_option_key" TEXT,
  ADD COLUMN "reward_option_label" TEXT,
  ADD COLUMN "reward_box_item_id" INTEGER;

CREATE UNIQUE INDEX "reward_tier_options_tier_option_key"
  ON "reward_tier_options"("reward_tier_id", "option_key");
CREATE INDEX "reward_tier_options_tier_active_order_idx"
  ON "reward_tier_options"("reward_tier_id", "is_active", "display_order");
CREATE INDEX "reward_tier_options_box_item_id_idx"
  ON "reward_tier_options"("box_item_id");
CREATE UNIQUE INDEX "reward_option_contents_option_item_order_key"
  ON "reward_option_contents"("reward_option_id", "item_id", "display_order");
CREATE INDEX "reward_option_contents_option_order_idx"
  ON "reward_option_contents"("reward_option_id", "display_order");
CREATE INDEX "reward_option_contents_item_id_idx"
  ON "reward_option_contents"("item_id");
CREATE INDEX "user_reward_tier_claims_reward_option_id_idx"
  ON "user_reward_tier_claims"("reward_option_id");

ALTER TABLE "reward_tier_options"
  ADD CONSTRAINT "reward_tier_options_reward_tier_id_fkey"
  FOREIGN KEY ("reward_tier_id") REFERENCES "reward_tiers"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "reward_option_contents"
  ADD CONSTRAINT "reward_option_contents_reward_option_id_fkey"
  FOREIGN KEY ("reward_option_id") REFERENCES "reward_tier_options"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "user_reward_tier_claims"
  ADD CONSTRAINT "user_reward_tier_claims_reward_option_id_fkey"
  FOREIGN KEY ("reward_option_id") REFERENCES "reward_tier_options"("id") ON DELETE SET NULL ON UPDATE CASCADE;

INSERT INTO "reward_tier_options" (
  "reward_tier_id",
  "option_key",
  "label",
  "box_item_id",
  "is_active",
  "display_order",
  "updated_at"
)
SELECT
  "id",
  'DEFAULT',
  'Recompensa padrao',
  "box_game_item_id",
  true,
  0,
  CURRENT_TIMESTAMP
FROM "reward_tiers"
WHERE "box_game_item_id" IS NOT NULL
ON CONFLICT ("reward_tier_id", "option_key") DO NOTHING;

INSERT INTO "reward_option_contents" (
  "reward_option_id",
  "item_id",
  "quantity",
  "display_order",
  "updated_at"
)
SELECT
  options."id",
  tier_items."game_item_id"::integer,
  tier_items."quantity",
  tier_items."display_order",
  CURRENT_TIMESTAMP
FROM "reward_tier_items" tier_items
JOIN "reward_tier_options" options
  ON options."reward_tier_id" = tier_items."reward_tier_id"
  AND options."option_key" = 'DEFAULT'
WHERE tier_items."game_item_id" ~ '^[0-9]+$'
ON CONFLICT ("reward_option_id", "item_id", "display_order") DO NOTHING;

UPDATE "user_reward_tier_claims" claims
SET
  "reward_option_id" = options."id",
  "reward_option_key" = options."option_key",
  "reward_option_label" = options."label",
  "reward_box_item_id" = options."box_item_id"
FROM "reward_tier_options" options
WHERE options."reward_tier_id" = claims."reward_tier_id"
  AND options."option_key" = 'DEFAULT'
  AND claims."reward_option_id" IS NULL;
