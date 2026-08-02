import type { FastifyInstance } from "fastify";

import { postMissionCompletedController } from "./mission-webhook.controller.js";

// Rota do webhook do watcher externo de missoes. Autenticacao via header
// Authorization: Bearer <BATTLE_PASS_WEBHOOK_SECRET> validado no controller
// (nao usa cookie/CSRF/origin porque nao vem do navegador do usuario).
export async function missionWebhookRoutes(app: FastifyInstance) {
  app.post("/mission-completed", postMissionCompletedController);
}
