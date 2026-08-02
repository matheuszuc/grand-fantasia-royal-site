-- AlterTable
ALTER TABLE "arena_win_baselines" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "daily_login_claims" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "daily_login_cycles" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "daily_login_rewards" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "daily_login_seasons" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "reward_option_contents" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "updated_at" DROP DEFAULT;

-- AlterTable
ALTER TABLE "reward_tier_options" ALTER COLUMN "id" DROP DEFAULT,
ALTER COLUMN "updated_at" DROP DEFAULT;

-- RenameIndex
ALTER INDEX "reward_option_contents_option_item_order_key" RENAME TO "reward_option_contents_reward_option_id_item_id_display_ord_key";

-- RenameIndex
ALTER INDEX "reward_option_contents_option_order_idx" RENAME TO "reward_option_contents_reward_option_id_display_order_idx";

-- RenameIndex
ALTER INDEX "reward_tier_options_tier_active_order_idx" RENAME TO "reward_tier_options_reward_tier_id_is_active_display_order_idx";

-- RenameIndex
ALTER INDEX "reward_tier_options_tier_option_key" RENAME TO "reward_tier_options_reward_tier_id_option_key_key";
