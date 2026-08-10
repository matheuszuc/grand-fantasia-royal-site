import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { paymentCreationRateLimit } from "../security/rate-limit.js";
import {
  createOrderController,
  getCurrentUserOrderStatusController,
  listCurrentUserOrdersController
} from "./orders.controller.js";

export async function ordersRoutes(app: FastifyInstance) {
  app.get<{ Querystring: { page?: string; limit?: string } }>(
    "/",
    { preHandler: [requireAllowedOrigin] },
    listCurrentUserOrdersController
  );
  app.get<{ Params: { orderNumber: string } }>(
    "/:orderNumber/status",
    { preHandler: [requireAllowedOrigin] },
    getCurrentUserOrderStatusController
  );

  app.post(
    "/",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf, paymentCreationRateLimit]
    },
    createOrderController
  );
}
