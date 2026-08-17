import type { FastifyReply, FastifyRequest } from "fastify";

import { AppError } from "../../utils/safe-error.js";
import { getHeaderValue } from "../idempotency/idempotency.utils.js";
import { wooviWebhookService } from "./woovi-webhook.service.js";

export async function wooviWebhookController(request: FastifyRequest, reply: FastifyReply) {
  if (typeof request.body !== "string") {
    throw new AppError(400, "WOOVI_WEBHOOK_INVALID", "Webhook invalido.");
  }

  const result = await wooviWebhookService.handle(
    request.body,
    getHeaderValue(request.headers["x-openpix-signature"]),
    request.id
  );
  reply.send(result);
}
