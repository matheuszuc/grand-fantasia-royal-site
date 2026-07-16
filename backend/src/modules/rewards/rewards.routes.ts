import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import {
  claimRewardTierController,
  getPublicRewardTiersController,
  getRewardScaleController
} from "./rewards.controller.js";

export async function rewardsRoutes(app: FastifyInstance) {
  app.get(
    "/scale",
    {
      preHandler: [requireAllowedOrigin]
    },
    getRewardScaleController
  );
  app.get(
    "/tiers/public",
    {
      preHandler: [requireAllowedOrigin]
    },
    getPublicRewardTiersController
  );
  app.post(
    "/tiers/:tierCode/claim",
    {
      preHandler: [requireAllowedOrigin, requireJsonContentType, requireCsrf]
    },
    claimRewardTierController
  );
}
