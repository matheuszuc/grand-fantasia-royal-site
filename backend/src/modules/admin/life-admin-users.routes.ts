import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminWriteRateLimit } from "../security/rate-limit.js";
import { postLifeAdminPasswordResetController } from "./life-admin-users.controller.js";

// Rotas de usuarios da Life Admin Tool (prefixo /internal/life-admin/users). Mesmo
// mecanismo das rotas /internal/life-admin/finance: SOMENTE API key (X-Admin-Api-Key),
// sem cookie/CSRF/Origin. Escrita sensivel: scope dedicado "password_reset", rate limit
// de escrita e confirmationCode (ADMIN_RESET_CONFIRMATION_CODE).
export async function lifeAdminUsersRoutes(app: FastifyInstance) {
  app.post(
    "/reset-password",
    {
      preHandler: [
        requireAdminToolAuth("password_reset"),
        adminWriteRateLimit,
        requireJsonContentType
      ]
    },
    postLifeAdminPasswordResetController
  );
}
