import type { FastifyInstance } from "fastify";

import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { getAdminOrdersPurchaseTotalsController } from "./admin-orders.controller.js";

// Rotas de LEITURA de pedidos acessadas pela ferramenta externa via API key
// (X-Admin-Api-Key, scope "orders_read"), sem cookie/CSRF/Origin.
export async function adminOrdersRoutes(app: FastifyInstance) {
  const readPreHandler = [requireAdminToolAuth("orders_read")];

  app.get("/purchase-totals", { preHandler: readPreHandler }, getAdminOrdersPurchaseTotalsController);
}
