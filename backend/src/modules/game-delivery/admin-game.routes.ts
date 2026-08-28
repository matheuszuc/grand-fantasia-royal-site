import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import {
  getAdminGameReconciliationController,
  getPrestigeTypesController,
  postAdminGameReconciliationController,
  postAdminAdjustPrestigeController,
  postAdminBanAccountController,
  postAdminCreditApController,
  postAdminSendItemController
} from "./admin-game-actions.controller.js";

// Rotas de ESCRITA/leitura oficiais no jogo (prefixo /admin/game). Acessadas SOMENTE pela
// ferramenta externa via API key (X-Admin-Api-Key), sem cookie/CSRF/Origin. Consultas
// puras de dados do jogo (inventario, gold-ranking) NAO passam mais por aqui — a Tool
// consulta o Postgres do jogo diretamente (GAME_DB_ONLY). As rotas abaixo cobrem apenas
// as acoes que precisam permanecer como escrita oficial via backend (auditoria,
// idempotencia, regras de carteira) ou que ainda dependem de validacao de contrato.
export async function adminGameRoutes(app: FastifyInstance) {
  // Acoes de ESCRITA (scope "game_delivery"): recarga de AP e envio de item. Exigem
  // confirmationCode (validado no controller) e usam o rate limit de escrita. Escrita
  // direta no GF, sem fila. Sem CSRF/Origin (ferramenta externa via API key).
  const gameDeliveryWritePreHandler = [
    requireAdminToolAuth("game_delivery"),
    adminWriteRateLimit,
    requireJsonContentType
  ];

  app.post("/credit-ap", { preHandler: gameDeliveryWritePreHandler }, postAdminCreditApController);
  app.post("/send-item", { preHandler: gameDeliveryWritePreHandler }, postAdminSendItemController);
  app.get(
    "/reconciliation",
    { preHandler: [requireAdminToolAuth("game_delivery"), adminReadRateLimit] },
    getAdminGameReconciliationController
  );
  app.post(
    "/reconciliation/:id",
    { preHandler: gameDeliveryWritePreHandler },
    postAdminGameReconciliationController
  );

  // Fama/prestigio (scope proprio "game_prestige"): leitura do catalogo de tipos e ajuste
  // de pontos de um personagem. O catalogo e leitura pura (adminReadRateLimit); o ajuste e
  // escrita direta no gf_gs com confirmationCode (adminWriteRateLimit) e prestigeId
  // validado contra o catalogo conhecido (PRESTIGE_ID_SET, no schema).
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
  // no gf_ms.tb_user. Escrita direta com confirmationCode (adminWriteRateLimit). Bloqueia
  // absolutamente o ban de contas GM (byauthority = 5), sem override, ver controller.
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
}
