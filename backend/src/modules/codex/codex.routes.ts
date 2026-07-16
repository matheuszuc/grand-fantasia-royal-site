import type { FastifyInstance } from "fastify";

import { codexRateLimit } from "../security/rate-limit.js";
import { getCodexItemController, listCodexItemsController } from "./codex.controller.js";

export async function codexRoutes(app: FastifyInstance) {
  app.get(
    "/items",
    {
      preHandler: [codexRateLimit]
    },
    listCodexItemsController
  );

  app.get(
    "/items/:id",
    {
      preHandler: [codexRateLimit]
    },
    getCodexItemController
  );
}
