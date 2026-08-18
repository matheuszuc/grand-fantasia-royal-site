import type { FastifyInstance } from "fastify";

import { wooviWebhookController } from "./woovi-webhook.controller.js";

export async function wooviWebhookRoutes(app: FastifyInstance) {
  // HMAC deve ser calculado sobre os bytes JSON originais, antes do parse.
  app.removeContentTypeParser("application/json");
  app.addContentTypeParser("application/json", { parseAs: "string" }, (_request, body, done) => {
    done(null, body);
  });

  app.post("/woovi", wooviWebhookController);
}
