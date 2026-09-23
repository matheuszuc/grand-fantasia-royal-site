import { z } from "zod";

const discordId = z.string().regex(/^\d{15,22}$/);
const discordUrl = z.string().url().refine((value) => {
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      ["discord.com", "www.discord.com"].includes(url.hostname.toLowerCase()) &&
      /^\/channels\/\d+\/\d+\/\d+$/.test(url.pathname) &&
      !url.search && !url.hash;
  } catch {
    return false;
  }
});
const publishedAt = z.iso.datetime({ offset: true });
const discordCdnHosts = new Set(["cdn.discordapp.com", "media.discordapp.net"]);

function isAllowedDiscordImageUrl(value: string) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" && discordCdnHosts.has(url.hostname.toLowerCase());
  } catch {
    return false;
  }
}

function isValidYoutubeUrl(value: string) {
  try {
    const url = new URL(value);
    if (url.protocol !== "https:") return false;
    const hostname = url.hostname.toLowerCase();
    if (hostname === "youtu.be") {
      return /^[A-Za-z0-9_-]{11}$/.test(url.pathname.slice(1)) && !url.pathname.slice(1).includes("/");
    }
    if (hostname === "youtube.com" || hostname === "www.youtube.com") {
      return url.pathname === "/watch" && /^[A-Za-z0-9_-]{11}$/.test(url.searchParams.get("v") ?? "");
    }
    return false;
  } catch {
    return false;
  }
}

const newsUpsert = z.object({
  action: z.literal("upsert"),
  contentType: z.literal("news"),
  discordMessageId: discordId,
  category: z.enum(["anuncio", "evento"]),
  language: z.enum(["pt-BR", "en-US", "es", "fr"]),
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(20_000),
  imageUrl: z.string().url().max(2_000).refine(isAllowedDiscordImageUrl).nullable().optional(),
  discordMessageUrl: discordUrl,
  publishedAt
});

const videoUpsert = z.object({
  action: z.literal("upsert"),
  contentType: z.literal("video"),
  discordMessageId: discordId,
  youtubeUrl: z.string().url().max(2_000).refine(isValidYoutubeUrl),
  description: z.string().trim().max(20_000).nullable().optional(),
  discordMessageUrl: discordUrl,
  publishedAt
});

const deleteEvent = z.object({
  action: z.literal("delete"),
  contentType: z.enum(["news", "video"]),
  discordMessageId: discordId
});

export const discordContentWebhookSchema = z.union([newsUpsert, videoUpsert, deleteEvent]);
export type DiscordContentWebhookBody = z.infer<typeof discordContentWebhookSchema>;

export const newsQuerySchema = z.object({
  categoria: z.enum(["anuncio", "evento"]).optional(),
  idioma: z.enum(["pt-BR", "en-US", "es", "fr"]),
  page: z.coerce.number().int().positive().max(1000).default(1),
  limit: z.coerce.number().int().positive().max(50).default(6)
});

export const videosQuerySchema = z.object({
  page: z.coerce.number().int().positive().max(1000).default(1),
  limit: z.coerce.number().int().positive().max(50).default(12)
});
