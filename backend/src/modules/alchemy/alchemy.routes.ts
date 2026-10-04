import type { FastifyInstance, FastifyReply, FastifyRequest } from "fastify";
import { z } from "zod";

import { sessionCookieName } from "../../config/cookies.js";
import { AppError } from "../../utils/safe-error.js";
import { authService } from "../auth/auth.service.js";
import { consumeRateLimit } from "../security/rate-limit.js";
import { alchemyService } from "./alchemy.service.js";

export const ALCHEMY_SEARCH_RATE_LIMIT = { max: 60, window: "1 minute" };

const searchQuerySchema = z.object({
  q: z.string().trim().min(2).max(60)
});

async function searchItemsController(request: FastifyRequest, reply: FastifyReply) {
  reply.header("Cache-Control", "private, no-store");
  const user = await authService.getCurrentUser(request.cookies[sessionCookieName], {
    ip: request.ip,
    userAgent: request.headers["user-agent"]
  });
  const allowed = consumeRateLimit({ key: `alchemy-search:user:${user.id}`, ...ALCHEMY_SEARCH_RATE_LIMIT });
  if (!allowed) throw new AppError(429, "RATE_LIMITED", "Muitas buscas. Tente novamente em instantes.");

  const { q } = searchQuerySchema.parse(request.query ?? {});
  reply.send({ items: await alchemyService.searchItems(q) });
}

export async function alchemyRoutes(app: FastifyInstance) {
  app.get("/items/search", searchItemsController);
}
