import type { FastifyReply, FastifyRequest } from "fastify";

import { getHeaderValue } from "../idempotency/idempotency.utils.js";
import { interWebhookService } from "./inter-webhook.service.js";

type Body = { pix?: Array<{ endToEndId?: string; txid?: string; valor?: string; chave?: string; horario?: string }> };

export async function interWebhookController(request: FastifyRequest, reply: FastifyReply) {
  const body = (request.body ?? {}) as Body;
  const result = await interWebhookService.handle(
    Array.isArray(body.pix) ? body.pix : [],
    getHeaderValue(request.headers["x-inter-webhook-secret"]),
    request.id
  );
  reply.send(result);
}
