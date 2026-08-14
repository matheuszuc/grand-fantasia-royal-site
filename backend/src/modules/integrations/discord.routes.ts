import type { FastifyInstance } from "fastify";

import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import {
  completeRegistrationDiscordController,
  deleteDiscordConnectionController,
  getDiscordCallbackController,
  getDiscordConnectController,
  getRegistrationDiscordConnectController,
  getRegistrationDiscordStatusController,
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
  app.get(
    "/register/status",
    { preHandler: [requireAllowedOrigin] },
    getRegistrationDiscordStatusController
  );
  app.post(
    "/register/connect",
    { preHandler: [requireAllowedOrigin] },
    getRegistrationDiscordConnectController
  );
  app.post(
    "/register/complete",
    { preHandler: [requireAllowedOrigin] },
    completeRegistrationDiscordController
  );
  app.delete(
    "/disconnect",
    { preHandler: [requireAllowedOrigin, requireCsrf] },
    deleteDiscordConnectionController
  );
}
