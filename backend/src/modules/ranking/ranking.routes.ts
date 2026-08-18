import type { FastifyInstance } from "fastify";

import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireAdmin } from "../../middlewares/require-admin.js";
import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminWriteRateLimit, rankingRateLimit } from "../security/rate-limit.js";
import {
  getAdminChampionsController,
  getAdminRankingHistoryController,
  getMonthlyMvpRankingController,
  getMvpRankingController,
  postAdminSnapshotRankingController
} from "./ranking.controller.js";

// Rotas publicas do Hall da Fama (prefixo /api/ranking). Sem autenticacao: qualquer
// visitante pode ver o ranking. Protegidas apenas por rate limit (30 req/min por IP).
export async function rankingRoutes(app: FastifyInstance) {
  app.get(
    "/mvp",
    {
      preHandler: [rankingRateLimit]
    },
    getMvpRankingController
  );

  app.get(
    "/mvp/monthly",
    {
      preHandler: [rankingRateLimit]
    },
    getMonthlyMvpRankingController
  );
}

// Rotas de ranking do painel admin (prefixo /api/admin/ranking).
export async function adminRankingRoutes(app: FastifyInstance) {
  // Leitura dos campeoes: painel web, admin logado por cookie.
  app.get(
    "/champions",
    {
      preHandler: [requireAllowedOrigin, requireAdmin]
    },
    getAdminChampionsController
  );

  // Disparo manual do fechamento mensal do ranking. Acessado SOMENTE pela ferramenta
  // externa via API key (X-Admin-Api-Key, scope "ranking_reset"), sem cookie/CSRF/
  // Origin. Exige confirmationCode no corpo e respeita o rate limit de escrita admin.
  app.post(
    "/reset-season",
    {
      preHandler: [
        requireAdminToolAuth("ranking_reset"),
        adminWriteRateLimit,
        requireJsonContentType
      ]
    },
    postAdminSnapshotRankingController
  );

  app.get(
    "/history",
    { preHandler: [requireAdminToolAuth("ranking_reset")] },
    getAdminRankingHistoryController
  );
}
