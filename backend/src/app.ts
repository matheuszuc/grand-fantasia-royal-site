import { profileRoutes } from "./modules/profile/profile.routes.js";
import cookie from "@fastify/cookie";
import cors from "@fastify/cors";
import helmet from "@fastify/helmet";
import rateLimit from "@fastify/rate-limit";
import Fastify from "fastify";

import { corsOptions } from "./config/cors.js";
import { env, isPaymentSimulatorEnabled } from "./config/env.js";
import { adminRoutes } from "./modules/admin/admin.routes.js";
import { authRoutes } from "./modules/auth/auth.routes.js";
import {
  adminBattlePassCompatibilityRoutes,
  adminBattlePassRoutes
} from "./modules/battle-pass/admin-battle-pass.routes.js";
import { battlePassRoutes } from "./modules/battle-pass/battle-pass.routes.js";
import { clientErrorsRoutes } from "./modules/client-errors/client-errors.routes.js";
import { alchemyRoutes } from "./modules/alchemy/alchemy.routes.js";
import { codexRoutes } from "./modules/codex/codex.routes.js";
import { dailyLoginRoutes } from "./modules/daily-login/daily-login.routes.js";
import { discordContentPublicRoutes, discordContentWebhookRoutes } from "./modules/discord-content/discord-content.routes.js";
import { adminDiscordRoutes } from "./modules/integrations/admin-discord.routes.js";
import { lifeAdminUsersRoutes } from "./modules/admin/life-admin-users.routes.js";
import { discordIntegrationRoutes } from "./modules/integrations/discord.routes.js";
import { adminInvitationRoutes, invitationRoutes } from "./modules/invitations/invitations.routes.js";
import {
  adminDashboardRoutes,
  dashboardRoutes,
  lifeAdminFinanceRoutes
} from "./modules/dashboard/dashboard.routes.js";
import { devPaymentsRoutes } from "./modules/dev/dev-payments.routes.js";
import { adminGameRoutes } from "./modules/game-delivery/admin-game.routes.js";
import { ordersRoutes } from "./modules/orders/orders.routes.js";
import { wooviWebhookRoutes } from "./modules/payments/woovi-webhook.routes.js";
import { adminRankingRoutes, rankingRoutes } from "./modules/ranking/ranking.routes.js";
import { adminOrdersRoutes } from "./modules/orders/admin-orders.routes.js";
import { adminRewardsRoutes } from "./modules/rewards/admin-rewards.routes.js";
import { manualRewardPurchaseRoutes } from "./modules/rewards/manual-reward-purchase.routes.js";
import { adminAccountTransferRoutes } from "./modules/admin-account-transfer/admin-account-transfer.routes.js";
import { rewardsRoutes } from "./modules/rewards/rewards.routes.js";
import { adminSecurityRoutes } from "./modules/security/security-report.routes.js";
import { storeRoutes } from "./modules/store/store.routes.js";
import { registerErrorHandler } from "./middlewares/error-handler.js";
import { requestIdMiddleware } from "./middlewares/request-id.js";

export async function buildApp() {
  const app = Fastify({
    // Nao use `true`: somente os ranges explicitamente confiaveis podem influenciar
    // request.ip por X-Forwarded-For. Assim, clientes diretos nao conseguem forjar IP.
    trustProxy: env.TRUSTED_PROXY_CIDRS,
    logger: {
      level: env.NODE_ENV === "production" ? "info" : "debug",
      serializers: {
        req(request) {
          return { method: request.method, url: request.url?.split("?")[0], id: request.id };
        }
      },
      redact: ["req.headers.authorization", "req.headers.cookie", "res.headers.set-cookie"]
    }
  });

  registerErrorHandler(app);
  app.setNotFoundHandler((_request, reply) => {
    return reply.status(404).send({ error: { code: "NOT_FOUND", message: "Recurso nao encontrado." } });
  });
  app.addHook("onSend", async (_request, reply, payload) => {
    reply.header("Cache-Control", "private, no-store");
    reply.header("Pragma", "no-cache");
    return payload;
  });

  await app.register(helmet, {
    contentSecurityPolicy: {
      // API-only backend: responses are JSON, not HTML documents.
      // Strict CSP prevents any accidental HTML rendering and clickjacking.
      useDefaults: false,
      directives: {
        defaultSrc: ["'none'"],
        frameAncestors: ["'none'"]
      }
    },
    frameguard: {
      action: "deny"
    },
    referrerPolicy: {
      policy: "no-referrer"
    }
  });
  await app.register(cors, corsOptions);
  await app.register(cookie);
  await app.register(rateLimit, {
    global: true,
    max: env.RATE_LIMIT_GLOBAL_MAX,
    timeWindow: env.RATE_LIMIT_GLOBAL_WINDOW
  });
  await app.register(requestIdMiddleware);

  app.get("/health", async () => {
    return {
      status: "ok"
    };
  });

  await app.register(authRoutes, {
    prefix: "/auth"
  });
  await app.register(adminRoutes, {
    prefix: "/admin"
  });
  await app.register(dashboardRoutes, {
    prefix: "/users"
  });
  await app.register(storeRoutes, {
    prefix: "/api/store"
  });
  await app.register(rewardsRoutes, {
    prefix: "/api/rewards"
  });
  await app.register(dailyLoginRoutes, {
    prefix: "/api/daily-login"
  });
  await app.register(battlePassRoutes, {
    prefix: "/api/battle-pass"
  });
  await app.register(discordIntegrationRoutes, {
    prefix: "/api/integrations/discord"
  });
  await app.register(discordContentPublicRoutes);
  await app.register(discordContentWebhookRoutes, {
    prefix: "/webhooks"
  });
  await app.register(invitationRoutes, { prefix: "/api/invitations" });
  await app.register(adminInvitationRoutes, { prefix: "/admin/invitations" });
  await app.register(rankingRoutes, {
    prefix: "/api/ranking"
  });
  await app.register(alchemyRoutes, { prefix: "/api/alchemy" });
  await app.register(profileRoutes, { prefix: "/api/profile" });
  await app.register(codexRoutes, {
    prefix: "/api/codex"
  });
  await app.register(clientErrorsRoutes, {
    prefix: "/api/client-errors"
  });
  await app.register(adminRankingRoutes, {
    prefix: "/api/admin/ranking"
  });
  await app.register(adminBattlePassRoutes, {
    prefix: "/api/admin/battle-pass"
  });
  await app.register(adminBattlePassCompatibilityRoutes, {
    prefix: "/admin/battle-pass"
  });
  await app.register(adminGameRoutes, {
    prefix: "/admin/game"
  });
  await app.register(adminRewardsRoutes, {
    prefix: "/admin/rewards"
  });
  await app.register(manualRewardPurchaseRoutes, {
    prefix: "/admin/manual-reward-purchase"
  });
  await app.register(adminAccountTransferRoutes, {
    prefix: "/admin/account-transfer"
  });
  await app.register(adminOrdersRoutes, {
    prefix: "/admin/orders"
  });
  await app.register(adminDiscordRoutes, {
    prefix: "/admin/users"
  });
  await app.register(adminDashboardRoutes, {
    prefix: "/admin/dashboard"
  });
  await app.register(adminSecurityRoutes, {
    prefix: "/admin/security"
  });
  await app.register(lifeAdminFinanceRoutes, {
    prefix: "/internal/life-admin/finance"
  });
  await app.register(lifeAdminUsersRoutes, {
    prefix: "/internal/life-admin/users"
  });
  await app.register(ordersRoutes, {
    prefix: "/orders"
  });
  await app.register(wooviWebhookRoutes, {
    prefix: "/webhooks"
  });
  if (isPaymentSimulatorEnabled) {
    await app.register(devPaymentsRoutes, {
      prefix: "/dev/payments"
    });
  }

  // O cron da season do ranking e registrado exclusivamente em server.ts, junto dos
  // demais jobs reais. buildApp() nao cria timers para permanecer seguro em testes.

  // O cron de vitorias de Arena (registerArenaWinsCron) NAO e chamado aqui de proposito:
  // buildApp() roda em praticamente todo teste de rota via app.inject(), e um node-cron
  // ativo deixaria um timer pendurado impedindo `node --test` de encerrar sozinho.
  // E registrado apenas no processo real do servidor, em server.ts.

  return app;
}
