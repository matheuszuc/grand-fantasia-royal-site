ALTER TABLE "users"
ADD COLUMN "discord_user_id" TEXT,
ADD COLUMN "discord_username" TEXT,
ADD COLUMN "discord_global_name" TEXT,
ADD COLUMN "discord_avatar" TEXT,
ADD COLUMN "discord_linked_at" TIMESTAMP(3);

CREATE UNIQUE INDEX "users_discord_user_id_key" ON "users"("discord_user_id");
