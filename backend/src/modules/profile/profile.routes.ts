import type { FastifyInstance } from "fastify";

import { authRequired } from "../../middlewares/auth-required.js";
import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { profileRateLimit } from "../security/rate-limit.js";
import { getCharactersController, putAvatarController } from "./profile.controller.js";

// Perfil do jogador no painel (prefixo /api/profile): avatar do CAP 70 e personagens
// das contas do jogo vinculadas.
export async function profileRoutes(app: FastifyInstance) {
  app.get("/characters", { preHandler: [authRequired, requireAllowedOrigin, profileRateLimit] }, getCharactersController);
  app.put(
    "/avatar",
    { preHandler: [authRequired, requireAllowedOrigin, profileRateLimit, requireCsrf, requireJsonContentType] },
    putAvatarController
  );
}
