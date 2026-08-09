import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminWriteRateLimit } from "../security/rate-limit.js";
import {
  getAdminActiveRewardUsersController,
  getAdminRewardScaleConfigController,
  getAdminTierItemsController,
  postAdminDeleteTierItemController,
  postAdminGrantRewardTierController,
  postAdminResetRewardScaleController,
  postAdminResetRewardScaleUserController,
  postAdminSetRewardProgressController,
  postAdminUpsertTierItemController,
  putAdminRewardScaleConfigController
} from "./admin-rewards.controller.js";

// Rotas de ESCRITA da Escala de Recompensas acessadas pela ferramenta externa via API key
// (X-Admin-Api-Key, scope "reward_scale"), sem cookie/CSRF/Origin. Exigem confirmationCode
// (validado no controller) e usam o rate limit de escrita. Primeiro consumidor real do
// scope "reward_scale" — o reset em massa e as edicoes de tier seguem em cookie por ora.
export async function adminRewardsRoutes(app: FastifyInstance) {
  const writePreHandler = [
    requireAdminToolAuth("reward_scale"),
    adminWriteRateLimit,
    requireJsonContentType
  ];
  const readPreHandler = [requireAdminToolAuth("reward_scale")];

  app.get("/config", { preHandler: readPreHandler }, getAdminRewardScaleConfigController);
  app.get("/active-users", { preHandler: readPreHandler }, getAdminActiveRewardUsersController);
  app.get("/tier-items", { preHandler: readPreHandler }, getAdminTierItemsController);
  app.put("/config", { preHandler: writePreHandler }, putAdminRewardScaleConfigController);
  app.post("/reset", { preHandler: writePreHandler }, postAdminResetRewardScaleController);
  app.post("/reset-user", { preHandler: writePreHandler }, postAdminResetRewardScaleUserController);
  app.post("/grant-tier", { preHandler: writePreHandler }, postAdminGrantRewardTierController);
  app.post("/set-progress", { preHandler: writePreHandler }, postAdminSetRewardProgressController);
  app.post("/tier-items", { preHandler: writePreHandler }, postAdminUpsertTierItemController);
  app.post(
    "/tier-items/delete",
    { preHandler: writePreHandler },
    postAdminDeleteTierItemController
  );
}
