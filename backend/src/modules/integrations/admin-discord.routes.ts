import type { FastifyInstance } from "fastify";

import { requireJsonContentType } from "../../middlewares/content-type.js";
import { requireAdminToolAuth } from "../../middlewares/require-admin-tool-auth.js";
import { adminReadRateLimit, adminWriteRateLimit } from "../security/rate-limit.js";
import {
  getAdminDiscordLinkController,
  postAdminUnlinkDiscordController
} from "./admin-discord.controller.js";

// Rotas admin do vinculo Discord de um usuario do site (scope "discord_link"). Acessadas
// SOMENTE pela ferramenta externa via API key (X-Admin-Api-Key), sem cookie/CSRF/Origin —
// mesmo padrao das demais rotas /admin/* consumidas pela Life Admin Tool Node/Electron. Usadas para
// resolver casos em que o usuario perdeu acesso ao Discord antigo e precisa desvincular
// antes de vincular um novo.
export async function adminDiscordRoutes(app: FastifyInstance) {
  app.get(
    "/discord-link",
    { preHandler: [requireAdminToolAuth("discord_link"), adminReadRateLimit] },
    getAdminDiscordLinkController
  );
  app.post(
    "/discord-link/unlink",
    {
      preHandler: [
        requireAdminToolAuth("discord_link"),
        adminWriteRateLimit,
        requireJsonContentType
      ]
    },
    postAdminUnlinkDiscordController
  );
}
