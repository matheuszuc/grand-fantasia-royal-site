import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import { getAdminOrdersPurchaseTotalsController } from "./admin-orders.controller.js";
import {
  getManualCreditCandidatesController,
  getWooviWebhookStatsController,
  getWooviStatusController,
  postReconcileManualDeliveryController,
  postReconcileOrderController
} from "./admin-orders-reconcile.controller.js";

// Rotas de LEITURA de pedidos acessadas pela ferramenta externa via API key
// (X-Admin-Api-Key, scope "orders_read"), sem cookie/CSRF/Origin.
export async function adminOrdersRoutes(app: FastifyInstance) {
  const readPreHandler = [requireAdminToolAuth("orders_read"), adminReadRateLimit];

  app.get("/purchase-totals", { preHandler: readPreHandler }, getAdminOrdersPurchaseTotalsController);

  // Reconciliacao financeira de pedidos Woovi (scope proprio "payments_reconcile").
  // Escritas exigem confirmationCode no controller e usam o rate limit de escrita.
  const reconcileWritePreHandler = [
    requireAdminToolAuth("payments_reconcile"),
    adminWriteRateLimit,
    requireJsonContentType
  ];
  const reconcileReadPreHandler = [requireAdminToolAuth("payments_reconcile"), adminReadRateLimit];
  app.get("/woovi-webhook-stats", { preHandler: reconcileReadPreHandler }, getWooviWebhookStatsController);
  app.get("/:orderNumber/woovi-status", { preHandler: reconcileReadPreHandler }, getWooviStatusController);
  app.get(
    "/:orderNumber/manual-credit-candidates",
    { preHandler: reconcileReadPreHandler },
    getManualCreditCandidatesController
  );
  app.post("/:orderNumber/reconcile", { preHandler: reconcileWritePreHandler }, postReconcileOrderController);
  app.post(
    "/:orderNumber/reconcile-manual-delivery",
    { preHandler: reconcileWritePreHandler },
    postReconcileManualDeliveryController
  );
}
