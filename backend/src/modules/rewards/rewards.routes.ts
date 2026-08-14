import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { requireRewardScaleEnabled } from "../../middlewares/require-reward-scale-enabled.js";
import {
  claimRewardTierController,
  getPublicRewardTiersController,
  getRewardScaleController,
  getRewardScaleStatusController
} from "./rewards.controller.js";

export async function rewardsRoutes(app: FastifyInstance) {
  // Publico e sempre disponivel (mesmo com REWARD_SCALE_ENABLED=false) - e o proprio
  // meio do frontend saber se deve mostrar o menu "Escala" e as rotas da pagina.
  app.get(
    "/status",
    {
      preHandler: [requireAllowedOrigin]
    },
    getRewardScaleStatusController
  );
  app.post(
    "/scale",
    {
      preHandler: [requireAllowedOrigin, requireRewardScaleEnabled, requireJsonContentType, requireCsrf]
    },
    getRewardScaleController
  );
  app.get(
    "/tiers/public",
    {
      preHandler: [requireAllowedOrigin, requireRewardScaleEnabled]
    },
    getPublicRewardTiersController
  );
  app.post(
    "/tiers/:tierCode/claim",
    {
      preHandler: [requireAllowedOrigin, requireRewardScaleEnabled, requireJsonContentType, requireCsrf]
    },
    claimRewardTierController
  );
}
