import assert from "node:assert/strict";
import test from "node:test";

import { discordContentWebhookSchema } from "./discord-content.schemas.js";

const base = {
  action: "upsert" as const,
  discordMessageId: "123456789012345678",
  discordMessageUrl: "https://discord.com/channels/223456789012345678/323456789012345678/123456789012345678",
  publishedAt: "2026-08-16T12:00:00.000Z"
};

test("aceita apenas hosts HTTPS exatos para imagens e YouTube", () => {
  const news = { ...base, contentType: "news", category: "anuncio", language: "pt-BR", title: "x", description: "x", imageUrl: "https://cdn.discordapp.com/attachments/1/x.png" };
  const video = { ...base, contentType: "video", youtubeUrl: "https://www.youtube.com/watch?v=dQw4w9WgXcQ" };
  assert.equal(discordContentWebhookSchema.safeParse(news).success, true);
  assert.equal(discordContentWebhookSchema.safeParse(video).success, true);
  assert.equal(discordContentWebhookSchema.safeParse({ ...news, imageUrl: "https://cdn.discordapp.com.evil.example/x.png" }).success, false);
  assert.equal(discordContentWebhookSchema.safeParse({ ...video, youtubeUrl: "https://youtube.com.evil.example/watch?v=dQw4w9WgXcQ" }).success, false);
  assert.equal(discordContentWebhookSchema.safeParse({ ...video, discordMessageUrl: "http://discord.com/channels/1/2/3" }).success, false);
});
