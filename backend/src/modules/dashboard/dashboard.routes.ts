import type { FastifyInstance } from "fastify";

import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit } from "../security/rate-limit.js";
import {
  getAdminRevenueDashboardController,
  getCurrentUserDashboardController
} from "./dashboard.controller.js";

export async function dashboardRoutes(app: FastifyInstance) {
  app.get(
    "/me/dashboard",
    {
      preHandler: [requireAllowedOrigin]
    },
    getCurrentUserDashboardController
  );
}

// Rotas de LEITURA do dashboard admin (prefixo /admin/dashboard). Acessadas SOMENTE pela
// ferramenta externa via API key (X-Admin-Api-Key, scope "revenue_dashboard"), sem cookie/
// CSRF/Origin. Somente consulta, sem confirmationCode. Rate limit de leitura dedicado.
export async function adminDashboardRoutes(app: FastifyInstance) {
  app.get(
    "/revenue",
    {
      preHandler: [requireAdminToolAuth("revenue_dashboard"), adminReadRateLimit]
    },
    getAdminRevenueDashboardController
  );
}
