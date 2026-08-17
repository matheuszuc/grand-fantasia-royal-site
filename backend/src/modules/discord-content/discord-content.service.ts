import { timingSafeEqual } from "node:crypto";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import type { DiscordContentWebhookBody } from "./discord-content.schemas.js";

function safeEqual(expected: string, actual: string) {
  const a = Buffer.from(expected);
  const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

function bearerToken(header: string | undefined) {
  return header?.match(/^Bearer\s+(.+)$/i)?.[1]?.trim() ?? null;
}

export class DiscordContentService {
  authorize(header: string | undefined) {
    const secret = env.DISCORD_CONTENT_WEBHOOK_SECRET;
    if (!secret) throw new AppError(503, "SERVICE_UNAVAILABLE", "Endpoint indisponivel.");
    const token = bearerToken(header);
    if (!token || !safeEqual(secret, token)) throw new AppError(401, "UNAUTHORIZED", "Nao autorizado.");
  }

  async handle(payload: DiscordContentWebhookBody) {
    if (payload.action === "delete") {
      const result = payload.contentType === "news"
        ? await prisma.discordNews.deleteMany({ where: { discordMessageId: payload.discordMessageId } })
        : await prisma.discordVideo.deleteMany({ where: { discordMessageId: payload.discordMessageId } });
      return { applied: result.count > 0, action: "delete" as const };
    }

    if (payload.contentType === "news") {
      const item = await prisma.discordNews.upsert({
        where: { discordMessageId: payload.discordMessageId },
        create: {
          discordMessageId: payload.discordMessageId,
          category: payload.category,
          language: payload.language,
          title: payload.title,
          description: payload.description,
          imageUrl: payload.imageUrl ?? null,
          discordMessageUrl: payload.discordMessageUrl,
          publishedAt: new Date(payload.publishedAt)
        },
        update: {
          category: payload.category,
          language: payload.language,
          title: payload.title,
          description: payload.description,
          imageUrl: payload.imageUrl ?? null,
          discordMessageUrl: payload.discordMessageUrl,
          publishedAt: new Date(payload.publishedAt)
        }
      });
      return { applied: true, action: "upsert" as const, id: item.id };
    }

    const item = await prisma.discordVideo.upsert({
      where: { discordMessageId: payload.discordMessageId },
      create: {
        discordMessageId: payload.discordMessageId,
        youtubeUrl: payload.youtubeUrl,
        description: payload.description ?? null,
        discordMessageUrl: payload.discordMessageUrl,
        publishedAt: new Date(payload.publishedAt)
      },
      update: {
        youtubeUrl: payload.youtubeUrl,
        description: payload.description ?? null,
        discordMessageUrl: payload.discordMessageUrl,
        publishedAt: new Date(payload.publishedAt)
      }
    });
    return { applied: true, action: "upsert" as const, id: item.id };
  }

  async listNews(input: { category?: "anuncio" | "evento"; language: string; page: number; limit: number }) {
    const where = { language: input.language, ...(input.category ? { category: input.category } : {}) };
    const [items, total] = await Promise.all([
      prisma.discordNews.findMany({
        where,
        orderBy: [{ publishedAt: "desc" }, { discordMessageId: "desc" }],
        skip: (input.page - 1) * input.limit,
        take: input.limit
      }),
      prisma.discordNews.count({ where })
    ]);
    return { items, pagination: { page: input.page, limit: input.limit, total, totalPages: Math.ceil(total / input.limit) } };
  }

  async listVideos(input: { page: number; limit: number }) {
    const [items, total] = await Promise.all([
      prisma.discordVideo.findMany({
        orderBy: [{ publishedAt: "desc" }, { discordMessageId: "desc" }],
        skip: (input.page - 1) * input.limit,
        take: input.limit
      }),
      prisma.discordVideo.count()
    ]);
    return { items, pagination: { page: input.page, limit: input.limit, total, totalPages: Math.ceil(total / input.limit) } };
  }
}

export const discordContentService = new DiscordContentService();
