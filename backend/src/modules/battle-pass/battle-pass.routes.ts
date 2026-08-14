import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { paymentCreationRateLimit } from "../security/rate-limit.js";
import {
  getBattlePassStatusController,
  postBattlePassClaimController,
  postBattlePassPremiumOrderController,
  postBattlePassSiteVisitController,
  postBattlePassStartController
} from "./battle-pass.controller.js";

export async function battlePassRoutes(app: FastifyInstance) {
  app.post(
    "/status",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf]
    },
    getBattlePassStatusController
  );
  app.post(
    "/start",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf]
    },
    postBattlePassStartController
  );
  app.post(
    "/claims",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf]
    },
    postBattlePassClaimController
  );
  app.post(
    "/premium/order",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf, paymentCreationRateLimit]
    },
    postBattlePassPremiumOrderController
  );
  app.post(
    "/site-visit",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf]
    },
    postBattlePassSiteVisitController
  );
}
