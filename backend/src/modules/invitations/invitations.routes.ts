import type { FastifyInstance } from "fastify";

import { authRequired } from "../../middlewares/auth-required.js";
import { requireAllowedOrigin } from "../../middlewares/origin-check.js";
import { requireCsrf } from "../../middlewares/require-csrf.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit } from "../security/rate-limit.js";
import { getAdminInvitationsController, postInvitationCodeController } from "./invitations.controller.js";

export async function invitationRoutes(app: FastifyInstance) {
  app.post(
    "/code",
    { preHandler: [authRequired, requireAllowedOrigin, requireCsrf] },
    postInvitationCodeController
  );
}

export async function adminInvitationRoutes(app: FastifyInstance) {
  app.get(
    "/",
    { preHandler: [requireAdminToolAuth("invitations_read"), adminReadRateLimit] },
    getAdminInvitationsController
  );
}
