import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import {
  getDailyLoginStatusController,
  postDailyLoginClaimController,
  postDailyLoginVisitController
} from "./daily-login.controller.js";

export async function dailyLoginRoutes(app: FastifyInstance) {
  app.post(
    "/visit",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf]
    },
    postDailyLoginVisitController
  );
  app.post(
    "/status",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf]
    },
    getDailyLoginStatusController
  );
  app.post(
    "/claims/:day",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf]
    },
    postDailyLoginClaimController
  );
}
