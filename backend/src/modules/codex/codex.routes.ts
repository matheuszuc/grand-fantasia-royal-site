import type { FastifyInstance } from "fastify";
import { env } from "../../config/env.js";
import { requireWikiAccess } from "../../middlewares/require-wiki-access.js";

import { codexRateLimit } from "../security/rate-limit.js";
import { getCodexItemController, listCodexItemsController } from "./codex.controller.js";

export async function codexRoutes(app: FastifyInstance) {
  app.get("/status", async (_request, reply) => {
    reply.header("Cache-Control", "no-store").send({ enabled: env.WIKI_PUBLIC_ENABLED });
  });
  app.get(
    "/items",
    {
      preHandler: [requireWikiAccess, codexRateLimit]
    },
    listCodexItemsController
  );

  app.get(
    "/items/:id",
    {
      preHandler: [requireWikiAccess, codexRateLimit]
    },
    getCodexItemController
  );
}
