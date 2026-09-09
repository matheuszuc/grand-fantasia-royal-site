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

import type { FastifyReply, FastifyRequest } from "fastify";

import { AppError } from "../../utils/safe-error.js";
import { missionCompletedWebhookSchema } from "./mission-webhook.schemas.js";
import { missionWebhookService } from "./mission-webhook.service.js";

export async function postMissionCompletedController(
  request: FastifyRequest,
  reply: FastifyReply
) {
  // Autenticacao PRIMEIRO — antes de qualquer log detalhado ou parse — para nao
  // vazar informacao para quem nao esta autorizado.
  missionWebhookService.authorize(request.headers.authorization);

  const parsed = missionCompletedWebhookSchema.safeParse(request.body);
  if (!parsed.success) {
    throw new AppError(400, "BAD_REQUEST", "Payload invalido.");
  }

  const result = await missionWebhookService.handle(parsed.data);
  return reply.code(200).send(result);
}
