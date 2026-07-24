import type { FastifyInstance } from "fastify";

import { interWebhookController } from "./inter-webhook.controller.js";

export async function interWebhookRoutes(app: FastifyInstance) {
  app.post("/inter/pix", interWebhookController);
}
