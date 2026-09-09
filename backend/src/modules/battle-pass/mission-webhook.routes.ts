// @deprecated OBSOLETO — substituido pelo polling de mission-state.service.ts.
//
// Este webhook era alimentado pelo processo externo gf-mission-watcher, que rodava
// na VPS do jogo lendo os logs do ZoneServer. Esse processo se perdeu numa migracao
// de VPS e NAO sera reconstruido: a deteccao de missao concluida agora vem do cron
// de polling que le a funcao SQL somente-leitura public.mission_get direto no banco
// do jogo (ver mission-state-cron.service.ts, registrado em server.ts).
//
// O codigo segue aqui apenas ate o novo mecanismo ser validado em producao contra
// uma missao real. Depois disso, este arquivo e a rota /mission-completed em app.ts
// devem ser REMOVIDOS. Nenhum cliente legitimo o chama hoje.

import type { FastifyInstance } from "fastify";

import { postMissionCompletedController } from "./mission-webhook.controller.js";

// Rota do webhook do watcher externo de missoes. Autenticacao via header
// Authorization: Bearer <BATTLE_PASS_WEBHOOK_SECRET> validado no controller
// (nao usa cookie/CSRF/origin porque nao vem do navegador do usuario).
export async function missionWebhookRoutes(app: FastifyInstance) {
  app.post("/mission-completed", postMissionCompletedController);
}
