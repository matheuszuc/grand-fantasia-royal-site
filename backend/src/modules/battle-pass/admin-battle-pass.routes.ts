import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import {
  deleteCurrentBattlePassRewardSlotController,
  getBattlePassCatalogController,
  getCurrentBattlePassController,
  getCurrentBattlePassPlayersController,
  postCurrentBattlePassProgressResetController,
  postCurrentBattlePassVisibilityController,
  putCurrentBattlePassRewardSlotController,
  putBattlePassRewardController,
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

  app.get("/current/players", {
    preHandler: [requireAdminToolAuth("battle_pass"), adminReadRateLimit]
  }, getCurrentBattlePassPlayersController);

  app.get("/catalog", {
    preHandler: [requireAdminToolAuth("battle_pass"), adminReadRateLimit]
  }, getBattlePassCatalogController);

  app.post("/seasons/current/visibility", {
    preHandler: currentRewardsPreHandler
  }, postCurrentBattlePassVisibilityController);

  app.post("/current/reset-progress", {
    preHandler: currentRewardsPreHandler
  }, postCurrentBattlePassProgressResetController);

  app.put("/current/rewards", {
    preHandler: currentRewardsPreHandler
  }, putCurrentBattlePassRewardsController);

  app.put("/current/levels/:level/:track", {
    preHandler: currentRewardsPreHandler
  }, putCurrentBattlePassRewardSlotController);

  app.delete("/current/levels/:level/:track", {
    preHandler: currentRewardsPreHandler
  }, deleteCurrentBattlePassRewardSlotController);

  app.put("/rewards/:rewardId", {
    preHandler: currentRewardsPreHandler
  }, putBattlePassRewardController);
}

export async function adminBattlePassCompatibilityRoutes(app: FastifyInstance) {
  app.get("/catalog", {
    preHandler: [requireAdminToolAuth("battle_pass"), adminReadRateLimit]
  }, getBattlePassCatalogController);

  app.post("/seasons/current/visibility", {
    preHandler: currentRewardsPreHandler
  }, postCurrentBattlePassVisibilityController);

  app.put("/rewards", {
    preHandler: currentRewardsPreHandler
  }, putCurrentBattlePassRewardsController);

  app.put("/current/levels/:level/:track", {
    preHandler: currentRewardsPreHandler
  }, putCurrentBattlePassRewardSlotController);

  app.delete("/current/levels/:level/:track", {
    preHandler: currentRewardsPreHandler
  }, deleteCurrentBattlePassRewardSlotController);

  app.put("/rewards/:rewardId", {
    preHandler: currentRewardsPreHandler
  }, putBattlePassRewardController);
}
