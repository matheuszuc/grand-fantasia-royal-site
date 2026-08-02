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
