import type { FastifyInstance } from "fastify";

import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import {
  getSecurityDailyReportController,
  getSecurityEventsController,
  getLiveSecurityEventsController
} from "./security-report.controller.js";
import { adminReadRateLimit } from "./rate-limit.js";

// Rotas de LEITURA de seguranca admin (prefixo /admin/security). Acessadas SOMENTE pela
// ferramenta externa via API key (X-Admin-Api-Key, scope "security_audit"), sem cookie/
// CSRF/Origin. Somente consulta (agrega security_events), sem confirmationCode. Rate limit
// de leitura dedicado (adminReadRateLimit).
export async function adminSecurityRoutes(app: FastifyInstance) {
  app.get(
    "/daily-report",
    {
      preHandler: [requireAdminToolAuth("security_audit"), adminReadRateLimit]
    },
    getSecurityDailyReportController
  );
  app.get(
    "/events",
    {
      preHandler: [requireAdminToolAuth("security_audit"), adminReadRateLimit]
    },
    getSecurityEventsController
  );
  app.get(
    "/live-events",
    { preHandler: [requireAdminToolAuth("security_audit"), adminReadRateLimit] },
    getLiveSecurityEventsController
  );
}
