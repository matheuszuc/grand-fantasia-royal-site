import type { FastifyInstance } from "fastify";

import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit } from "../security/rate-limit.js";
import { getPaymentHealth } from "./payment-health.service.js";

export async function paymentHealthRoutes(app: FastifyInstance) {
  app.get(
    "/health",
    { preHandler: [requireAdminToolAuth("revenue_dashboard"), adminReadRateLimit] },
    async (_request, reply) => reply.send(await getPaymentHealth())
  );
}
