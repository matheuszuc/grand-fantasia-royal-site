-- AlterTable
ALTER TABLE "mission_state_baselines" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ranking_season_baselines" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "ranking_season_history" ALTER COLUMN "id" DROP DEFAULT;

-- AlterTable
ALTER TABLE "security_event_write_buckets" ALTER COLUMN "updated_at" DROP DEFAULT;
