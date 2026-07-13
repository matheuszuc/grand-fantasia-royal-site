import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import {
  getPrestigeTypesController,
  postAdminAdjustPrestigeController,
  postAdminBanAccountController,
  postAdminChangePasswordController,
  postAdminCreditApController,
  postAdminSendItemController
} from "./admin-game-actions.controller.js";
import {
  getGameAccountInventoryController,
  getGameGoldRankingController,
  getGameItemHoldingsController
} from "./game-inventory.controller.js";

// Rotas de LEITURA do inventario do jogo (prefixo /admin/game). Acessadas SOMENTE pela
// ferramenta externa via API key (X-Admin-Api-Key, scope "game_inventory"), sem cookie/
// CSRF/Origin. Somente consulta (SELECT no gf_gs), sem confirmationCode. Rate limit de
// leitura dedicado (adminReadRateLimit, 60/min por IP + apiKeyId).
export async function adminGameRoutes(app: FastifyInstance) {
  const preHandler = [requireAdminToolAuth("game_inventory"), adminReadRateLimit];

  app.get("/inventory", { preHandler }, getGameAccountInventoryController);
  app.get("/item-holdings", { preHandler }, getGameItemHoldingsController);

  // Ranking de gold: scope proprio "game_economy" (economia, separado do inventario).
  app.get(
    "/gold-ranking",
    { preHandler: [requireAdminToolAuth("game_economy"), adminReadRateLimit] },
    getGameGoldRankingController
  );

  // Acoes de ESCRITA (scope "game_delivery"): recarga de AP e envio de item. Exigem
  // confirmationCode (validado no controller) e usam o rate limit de escrita. Escrita
  // direta no GF, sem fila. Sem CSRF/Origin (ferramenta externa via API key).
  const writePreHandler = [
    requireAdminToolAuth("game_delivery"),
    adminWriteRateLimit,
    requireJsonContentType
  ];

  app.post("/credit-ap", { preHandler: writePreHandler }, postAdminCreditApController);
  app.post("/send-item", { preHandler: writePreHandler }, postAdminSendItemController);

  // Fama/prestigio (scope proprio "game_prestige"): leitura do catalogo de tipos e ajuste
  // de pontos de um personagem. O catalogo e leitura pura (adminReadRateLimit); o ajuste e
  // escrita direta no gf_gs com confirmationCode (adminWriteRateLimit).
  app.get(
    "/prestige-types",
    { preHandler: [requireAdminToolAuth("game_prestige"), adminReadRateLimit] },
    getPrestigeTypesController
  );
  app.post(
    "/adjust-prestige",
    {
      preHandler: [
        requireAdminToolAuth("game_prestige"),
        adminWriteRateLimit,
        requireJsonContentType
      ]
    },
    postAdminAdjustPrestigeController
  );

  // Moderacao (scope proprio "game_moderation"): ban/unban de conta escrevendo byauthority
  // no gf_ms.tb_user. Escrita direta com confirmationCode (adminWriteRateLimit).
  app.post(
    "/ban",
    {
      preHandler: [
        requireAdminToolAuth("game_moderation"),
        adminWriteRateLimit,
        requireJsonContentType
      ]
    },
    postAdminBanAccountController
  );

  // Troca de senha de conta (mesmo scope de moderacao "game_moderation"): grava o hash MD5
  // da nova senha em gf_ms.tb_user.password e .pwd. Escrita direta com confirmationCode
  // (adminWriteRateLimit). A senha e o hash nunca sao logados.
  app.post(
    "/change-password",
    {
      preHandler: [
        requireAdminToolAuth("game_moderation"),
        adminWriteRateLimit,
        requireJsonContentType
      ]
    },
    postAdminChangePasswordController
  );
}
