import { z } from "zod";

const discordId = z.string().regex(/^\d{15,22}$/);
const discordUrl = z.string().url().refine((url) => /^(?:https?:\/\/)?(?:www\.)?discord\.com\/channels\/\d+\/\d+\/\d+$/i.test(url));
const publishedAt = z.iso.datetime({ offset: true });

const newsUpsert = z.object({
  action: z.literal("upsert"),
  contentType: z.literal("news"),
  discordMessageId: discordId,
  category: z.enum(["anuncio", "evento"]),
  language: z.enum(["pt-BR", "en-US", "es", "fr"]),
  title: z.string().trim().min(1).max(300),
  description: z.string().trim().min(1).max(20_000),
  imageUrl: z.string().url().max(2_000).nullable().optional(),
  discordMessageUrl: discordUrl,
  publishedAt
});

const videoUpsert = z.object({
  action: z.literal("upsert"),
  contentType: z.literal("video"),
  discordMessageId: discordId,
  youtubeUrl: z.string().url().max(2_000).refine((url) => /(?:youtube\.com|youtu\.be)/i.test(url)),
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
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(6)
});

export const videosQuerySchema = z.object({
  page: z.coerce.number().int().positive().default(1),
  limit: z.coerce.number().int().positive().max(50).default(12)
});
