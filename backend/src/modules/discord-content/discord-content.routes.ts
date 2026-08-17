import type { FastifyInstance } from "fastify";

import { AppError } from "../../utils/safe-error.js";
import { discordContentWebhookSchema, newsQuerySchema, videosQuerySchema } from "./discord-content.schemas.js";
import { discordContentService } from "./discord-content.service.js";

function parseOrBadRequest<T>(result: { success: true; data: T } | { success: false }) {
  if (!result.success) throw new AppError(400, "BAD_REQUEST", "Dados invalidos.");
  return result.data;
}

export async function discordContentWebhookRoutes(app: FastifyInstance) {
  app.post("/discord-content", async (request, reply) => {
    discordContentService.authorize(request.headers.authorization);
    const body = parseOrBadRequest(discordContentWebhookSchema.safeParse(request.body));
    const result = await discordContentService.handle(body);
    reply.send(result);
  });
}

export async function discordContentPublicRoutes(app: FastifyInstance) {
  app.get("/noticias", async (request, reply) => {
    const query = parseOrBadRequest(newsQuerySchema.safeParse(request.query));
    reply.send(await discordContentService.listNews({
      category: query.categoria,
      language: query.idioma,
      page: query.page,
      limit: query.limit
    }));
  });

  app.get("/videos", async (request, reply) => {
    const query = parseOrBadRequest(videosQuerySchema.safeParse(request.query));
    reply.send(await discordContentService.listVideos(query));
  });
}
