import { createVerify } from "node:crypto";

import { Prisma } from "@prisma/client";
import { z } from "zod";

import { env } from "../../config/env.js";
import { prisma } from "../../database/prisma.js";
import { AppError } from "../../utils/safe-error.js";
import { hashRequest } from "../idempotency/idempotency.utils.js";
import { ordersService } from "../orders/orders.service.js";

const webhookEnvelopeSchema = z.object({
  event: z.string().min(1),
  charge: z.object({
    correlationID: z.string().uuid(),
    transactionID: z.string().min(1).max(200),
    status: z.string().min(1).max(80),
    value: z.number().int().positive()
  }).passthrough().optional()
}).passthrough();

type WooviChargeCompleted = NonNullable<z.infer<typeof webhookEnvelopeSchema>["charge"]>;

function isWooviRegistrationPing(envelope: z.infer<typeof webhookEnvelopeSchema>) {
  // Formato do ping de cadastro/teste da Woovi: o mesmo evento configurado,
  // mas sem `charge`. Nao aceite eventos arbitrarios sem assinatura.
  return !envelope.charge && envelope.event.toUpperCase() === "OPENPIX:CHARGE_COMPLETED";
}

export function verifyWooviSignature(
  rawPayload: string,
  signature: string | undefined,
  publicKey: string | undefined
) {
  if (!publicKey || !signature) return false;

  try {
    const verifier = createVerify("RSA-SHA256");
    verifier.update(rawPayload, "utf8");
    verifier.end();
    return verifier.verify(publicKey, signature, "base64");
  } catch {
    return false;
  }
}

function isUniqueError(error: unknown) {
  return (
    (error instanceof Prisma.PrismaClientKnownRequestError && error.code === "P2002") ||
    (typeof error === "object" && error !== null && "code" in error && error.code === "P2002")
  );
}

const WEBHOOK_PROCESSING_LEASE_MS = 5 * 60 * 1000;
const WEBHOOK_IDEMPOTENCY_TTL_MS = 7 * 24 * 60 * 60 * 1000;

export class WooviWebhookService {
  constructor(private readonly publicKeyProvider = () => env.WOOVI_WEBHOOK_PUBLIC_KEY) {}

  async handle(rawPayload: string, signature: string | undefined, requestId?: string) {
    let decoded: unknown;
    try {
      decoded = JSON.parse(rawPayload);
    } catch {
      throw new AppError(400, "WOOVI_WEBHOOK_INVALID", "Webhook invalido.");
    }

    const parsed = webhookEnvelopeSchema.safeParse(decoded);
    if (!parsed.success) {
      throw new AppError(400, "WOOVI_WEBHOOK_INVALID", "Webhook invalido.");
    }

    // A Woovi testa a URL durante o cadastro antes de disponibilizar a chave
    // publica. Esse ping e estritamente o evento CHARGE_COMPLETED sem charge.
    if (isWooviRegistrationPing(parsed.data)) {
      return { accepted: true, ignored: true, test: true };
    }

    // Todo payload com `charge` (inclusive eventos nao processados abaixo) exige
    // Assinatura RSA valida. Nenhum evento de pagamento pode usar a excecao do ping.
    const publicKey = this.publicKeyProvider();
    if (!publicKey) {
      throw new AppError(503, "WOOVI_NOT_CONFIGURED", "Webhook Pix nao configurado.");
    }
    if (!verifyWooviSignature(rawPayload, signature, publicKey)) {
      throw new AppError(401, "WOOVI_WEBHOOK_INVALID", "Webhook invalido.");
    }

    if (!parsed.data.event.toUpperCase().endsWith(":CHARGE_COMPLETED")) {
      return { accepted: true, ignored: true };
    }
    if (!parsed.data.charge) {
      return { accepted: true, ignored: true };
    }

    return this.handleCompletedCharge(parsed.data.charge, rawPayload, requestId);
  }

  private async handleCompletedCharge(charge: WooviChargeCompleted, rawPayload: string, requestId?: string) {
    if (charge.status.toUpperCase() !== "COMPLETED") {
      return { accepted: true, ignored: true };
    }

    const eventId = charge.transactionID;
    const key = `woovi:${charge.correlationID}:${eventId}`;
    const acquired = await this.acquire(key, charge.correlationID, eventId);
    if (!acquired) return { accepted: true, duplicate: true };

    try {
      const payment = await prisma.payment.findFirst({
        where: { provider: "woovi", orderId: charge.correlationID }
      });
      if (!payment) {
        await this.finish(key, { accepted: true, ignored: true, reason: "payment_not_found" });
        return { accepted: true, ignored: true };
      }

      const transactionMatches = !payment.providerTxid || payment.providerTxid === charge.transactionID;
      const amountMatches = payment.amountCents === charge.value && payment.currency === "BRL";
      if (!transactionMatches || !amountMatches) {
        await prisma.payment.update({
          where: { id: payment.id },
          data: {
            rawProviderStatus: charge.status,
            providerEventId: eventId,
            providerPayloadHash: hashRequest(rawPayload)
          }
        });
        const reason = transactionMatches ? "amount_mismatch" : "transaction_mismatch";
        await this.finish(key, { accepted: true, approved: false, reason });
        return { accepted: true, approved: false, reason };
      }

      const result = await ordersService.approvePaymentFromVerifiedWebhook({
        paymentId: payment.id,
        providerPaymentId: charge.correlationID,
        providerEventId: eventId,
        rawProviderStatus: charge.status,
        providerPayloadHash: hashRequest(rawPayload),
        requestId,
        metadata: {
          provider: "woovi",
          correlationID: charge.correlationID,
          transactionID: charge.transactionID,
          source: "rsa_verified_webhook"
        }
      });
      await this.finish(key, { accepted: true, approved: true, alreadyApproved: result.alreadyApproved });
      return { accepted: true, approved: true, alreadyApproved: result.alreadyApproved };
    } catch (error) {
      await prisma.idempotencyKey.updateMany({
        where: { scope: "payment_webhook", key, status: "processing" },
        data: { status: "failed", lockedUntil: null, responseStatus: null, responseBody: Prisma.JsonNull }
      });
      throw error;
    }
  }

  private async acquire(key: string, correlationID: string, eventId: string) {
    const now = new Date();
    const data = {
      requestMethod: "POST",
      requestPath: "/webhooks/woovi",
      requestHash: hashRequest({ provider: "woovi", correlationID, eventId }),
      status: "processing",
      responseStatus: null,
      responseBody: Prisma.JsonNull,
      lockedUntil: new Date(now.getTime() + WEBHOOK_PROCESSING_LEASE_MS),
      expiresAt: new Date(now.getTime() + WEBHOOK_IDEMPOTENCY_TTL_MS)
    } as const;

    try {
      await prisma.idempotencyKey.create({ data: { scope: "payment_webhook", key, ...data } });
      return true;
    } catch (error) {
      if (!isUniqueError(error)) throw error;
    }

    const reclaimed = await prisma.idempotencyKey.updateMany({
      where: {
        scope: "payment_webhook",
        key,
        OR: [
          { status: "failed" },
          { status: "processing", lockedUntil: null },
          { status: "processing", lockedUntil: { lte: now } }
        ]
      },
      data
    });
    return reclaimed.count === 1;
  }

  private async finish(key: string, responseBody: Prisma.InputJsonValue) {
    await prisma.idempotencyKey.update({
      where: { scope_key: { scope: "payment_webhook", key } },
      data: { status: "succeeded", responseStatus: 200, responseBody, lockedUntil: null }
    });
  }
}

export const wooviWebhookService = new WooviWebhookService();
