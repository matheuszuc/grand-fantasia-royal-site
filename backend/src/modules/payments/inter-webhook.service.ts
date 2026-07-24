import { createHash, timingSafeEqual } from "node:crypto";

import { Prisma } from "@prisma/client";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { hashRequest } from "../idempotency/idempotency.utils.js";
import { ordersService } from "../orders/orders.service.js";
import { interPixService } from "./providers/inter/inter-pix.service.js";

type InterPixEvent = { endToEndId?: string; txid?: string; valor?: string; chave?: string; horario?: string };

function safeEqual(expected: string, actual: string) {
  const a = Buffer.from(expected); const b = Buffer.from(actual);
  return a.length === b.length && timingSafeEqual(a, b);
}

function isUniqueError(error: unknown) {
  return error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002";
}

export class InterWebhookService {
  async handle(events: InterPixEvent[], secret: string | undefined, requestId?: string) {
    if (env.INTER_WEBHOOK_SECRET && (!secret || !safeEqual(env.INTER_WEBHOOK_SECRET, secret))) {
      throw new AppError(401, "INTER_WEBHOOK_INVALID", "Webhook inválido.");
    }
    for (const event of events.slice(0, 100)) await this.handleOne(event, requestId);
    return { accepted: true };
  }

  private async handleOne(event: InterPixEvent, requestId?: string) {
    if (!event.txid || !/^[a-zA-Z0-9]{26,35}$/.test(event.txid)) return;
    const eventId = event.endToEndId ?? createHash("sha256").update(JSON.stringify(event)).digest("hex");
    const key = `inter:${eventId}`;
    try {
      await prisma.idempotencyKey.create({ data: {
        scope: "payment_webhook", key, requestMethod: "POST", requestPath: "/webhooks/inter/pix",
        requestHash: hashRequest({ provider: "inter", txid: event.txid, eventId }), status: "processing"
      } });
    } catch (error) { if (isUniqueError(error)) return; throw error; }

    const payment = await prisma.payment.findFirst({ where: { provider: "inter", providerTxid: event.txid } });
    if (!payment) return this.finish(key, { accepted: true, ignored: true });

    // The callback is only a trigger. Approval trusts the authenticated mTLS GET,
    // never the amount/status received in the public webhook body.
    const charge = await interPixService.getPixCharge({ txid: event.txid });
    if (charge.status !== "approved" || charge.amountCents !== payment.amountCents || charge.currency !== payment.currency) {
      await prisma.payment.update({ where: { id: payment.id }, data: {
        rawProviderStatus: charge.statusDetail ?? charge.status,
        providerEventId: eventId,
        providerPayloadHash: hashRequest(charge)
      } });
      if (charge.status === "approved" && charge.amountCents !== payment.amountCents) {
        await this.finish(key, { accepted: true, approved: false, reason: "amount_mismatch" });
        return;
      }
      return this.finish(key, { accepted: true, approved: false });
    }
    const result = await ordersService.approvePaymentFromVerifiedWebhook({
      paymentId: payment.id,
      providerPaymentId: charge.providerPaymentId,
      providerEventId: eventId,
      rawProviderStatus: charge.statusDetail ?? charge.status,
      providerPayloadHash: hashRequest(charge),
      requestId,
      metadata: { provider: "inter", txid: event.txid, endToEndId: event.endToEndId ?? null }
    });
    await this.finish(key, { accepted: true, approved: true, alreadyApproved: result.alreadyApproved });
  }

  private async finish(key: string, responseBody: Prisma.InputJsonValue) {
    await prisma.idempotencyKey.update({ where: { scope_key: { scope: "payment_webhook", key } }, data: {
      status: "succeeded", responseStatus: 200, responseBody, lockedUntil: null
    } });
  }
}

export const interWebhookService = new InterWebhookService();
