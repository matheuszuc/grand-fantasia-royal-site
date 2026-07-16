import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import {
  getCurrentBattlePassController,
  putCurrentBattlePassRewardsController
} from "./battle-pass.controller.js";

export async function adminBattlePassRoutes(app: FastifyInstance) {
  app.get("/current", {
    preHandler: [requireAdminToolAuth("battle_pass"), adminReadRateLimit]
  }, getCurrentBattlePassController);

  app.put("/current/rewards", {
    preHandler: [
      requireAdminToolAuth("battle_pass"),
      adminWriteRateLimit,
      requireJsonContentType
    ]
  }, putCurrentBattlePassRewardsController);
}
