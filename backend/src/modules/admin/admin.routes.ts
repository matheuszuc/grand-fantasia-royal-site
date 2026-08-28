import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireAdmin } from "../../middlewares/require-admin.js";
import { requireAdminApiKeyIssuer } from "../../middlewares/require-admin-key-issuer.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { adminWriteRateLimit } from "../security/rate-limit.js";
import {
  getAdminApiKeysController,
  getAdminAuditLogsController,
  getAdminGameDeliveriesController,
  getAdminMeController,
  getAdminOrdersController,
  getAdminSummaryController,
  getAdminUsersController,
  postAdminReleaseHeldPaymentController,
  postAdminCreateApiKeyController,
  postAdminReplaceTierItemsController,
  postAdminRevokeApiKeyController,
  postAdminRenewApiKeyController,
  postAdminUpdateTierBoxController
} from "./admin.controller.js";

const preHandler = [requireAllowedOrigin, requireAdmin];
const writePreHandler = [
  requireAllowedOrigin,
  requireAdmin,
  adminWriteRateLimit,
  requireJsonContentType,
  requireCsrf
];
// Gestao de API keys: admin logado por cookie + allowlist de emissores.
const issuerReadPreHandler = [requireAllowedOrigin, requireAdminApiKeyIssuer];
const issuerWritePreHandler = [
  requireAllowedOrigin,
  requireAdminApiKeyIssuer,
  requireJsonContentType,
  requireCsrf
];

export async function adminRoutes(app: FastifyInstance) {
  app.get("/me", { preHandler }, getAdminMeController);
  app.get("/summary", { preHandler }, getAdminSummaryController);
  app.get("/users", { preHandler }, getAdminUsersController);
  app.get("/orders", { preHandler }, getAdminOrdersController);
  app.post(
    "/orders/:paymentId/release-held",
    { preHandler: writePreHandler },
    postAdminReleaseHeldPaymentController
  );
  app.get("/game-deliveries", { preHandler }, getAdminGameDeliveriesController);
  app.get("/audit-logs", { preHandler }, getAdminAuditLogsController);
  app.post(
    "/rewards/tiers/box",
    { preHandler: writePreHandler },
    postAdminUpdateTierBoxController
  );
  app.post(
    "/rewards/tiers/items",
    { preHandler: writePreHandler },
    postAdminReplaceTierItemsController
  );

  // Gestao de API keys (cookie + allowlist de emissores).
  app.post("/api-keys", { preHandler: issuerWritePreHandler }, postAdminCreateApiKeyController);
  app.get("/api-keys", { preHandler: issuerReadPreHandler }, getAdminApiKeysController);
  app.post(
    "/api-keys/:id/revoke",
    { preHandler: issuerWritePreHandler },
    postAdminRevokeApiKeyController
  );
  app.post(
    "/api-keys/:id/renew",
    { preHandler: issuerWritePreHandler },
    postAdminRenewApiKeyController
  );
}
