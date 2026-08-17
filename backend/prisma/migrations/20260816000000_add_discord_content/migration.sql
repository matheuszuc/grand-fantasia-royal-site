CREATE TABLE "discord_news" (
    "id" UUID NOT NULL,
    "discord_message_id" TEXT NOT NULL,
    "category" TEXT NOT NULL,
    "language" TEXT NOT NULL,
    "title" TEXT NOT NULL,
    "description" TEXT NOT NULL,
    "image_url" TEXT,
    "discord_message_url" TEXT NOT NULL,
    "published_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "discord_news_pkey" PRIMARY KEY ("id")
);

CREATE TABLE "discord_videos" (
    "id" UUID NOT NULL,
    "discord_message_id" TEXT NOT NULL,
    "youtube_url" TEXT NOT NULL,
    "description" TEXT,
    "discord_message_url" TEXT NOT NULL,
    "published_at" TIMESTAMP(3) NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMP(3) NOT NULL,
    CONSTRAINT "discord_videos_pkey" PRIMARY KEY ("id")
);

CREATE UNIQUE INDEX "discord_news_discord_message_id_key" ON "discord_news"("discord_message_id");
CREATE INDEX "discord_news_language_category_published_at_idx" ON "discord_news"("language", "category", "published_at" DESC);
CREATE INDEX "discord_news_language_published_at_idx" ON "discord_news"("language", "published_at" DESC);
CREATE UNIQUE INDEX "discord_videos_discord_message_id_key" ON "discord_videos"("discord_message_id");
CREATE INDEX "discord_videos_published_at_idx" ON "discord_videos"("published_at" DESC);
