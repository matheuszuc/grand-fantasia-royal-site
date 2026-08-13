import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { simulateApprovedPaymentController } from "./dev-payments.controller.js";
import { requireLoopbackRequest } from "./require-loopback.js";

export async function devPaymentsRoutes(app: FastifyInstance) {
  app.post(
    "/simulate-approved",
    {
      preHandler: [requireLoopbackRequest, requireAllowedOrigin, requireJsonContentType]
    },
    simulateApprovedPaymentController
  );
}
