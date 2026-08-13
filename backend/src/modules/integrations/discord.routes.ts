import type { FastifyInstance } from "fastify";

import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import {
  deleteDiscordConnectionController,
  getDiscordCallbackController,
  getDiscordConnectController,
  getDiscordStatusController
} from "./discord.controller.js";

export async function discordIntegrationRoutes(app: FastifyInstance) {
  app.get("/", { preHandler: [requireAllowedOrigin] }, getDiscordStatusController);
  app.post(
    "/connect",
    { preHandler: [requireAllowedOrigin, requireCsrf] },
    getDiscordConnectController
  );
  app.get("/callback", getDiscordCallbackController);
  app.delete(
    "/disconnect",
    { preHandler: [requireAllowedOrigin, requireCsrf] },
    deleteDiscordConnectionController
  );
}
