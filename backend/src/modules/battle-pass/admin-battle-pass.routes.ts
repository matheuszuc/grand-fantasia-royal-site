import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import {
  getCurrentBattlePassController,
  putCurrentBattlePassRewardsController
} from "./battle-pass.controller.js";

const currentRewardsPreHandler = [
  requireAdminToolAuth("battle_pass"),
  adminWriteRateLimit,
  requireJsonContentType
];

export async function adminBattlePassRoutes(app: FastifyInstance) {
  app.get("/current", {
    preHandler: [requireAdminToolAuth("battle_pass"), adminReadRateLimit]
  }, getCurrentBattlePassController);

  app.put("/current/rewards", {
    preHandler: currentRewardsPreHandler
  }, putCurrentBattlePassRewardsController);
}

export async function adminBattlePassCompatibilityRoutes(app: FastifyInstance) {
  app.put("/rewards", {
    preHandler: currentRewardsPreHandler
  }, putCurrentBattlePassRewardsController);
}
