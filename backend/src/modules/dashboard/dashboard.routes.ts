import type { FastifyInstance } from "fastify";

import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit } from "../security/rate-limit.js";
import {
  getFinanceIntegrityController,
  getFinanceRoyalCoinPackagesController,
  getFinanceSourcesController,
  getFinanceSummaryController,
  getFinanceTimeseriesController,
  getFinanceTransactionsController,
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

export async function lifeAdminFinanceRoutes(app: FastifyInstance) {
  const preHandler = [requireAdminToolAuth("revenue_dashboard"), adminReadRateLimit];

  app.get("/summary", { preHandler }, getFinanceSummaryController);
  app.get("/timeseries", { preHandler }, getFinanceTimeseriesController);
  app.get("/sources", { preHandler }, getFinanceSourcesController);
  app.get("/royal-coin-packages", { preHandler }, getFinanceRoyalCoinPackagesController);
  app.get("/transactions", { preHandler }, getFinanceTransactionsController);
  app.get("/integrity", { preHandler }, getFinanceIntegrityController);
}
