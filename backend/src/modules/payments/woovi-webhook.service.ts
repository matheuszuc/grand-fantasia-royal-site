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
    endToEndId: z.string().min(1).max(200).optional(),
    status: z.string().min(1).max(80),
    value: z.number().int().positive()
  }).passthrough().optional(),
  refundTransaction: z.object({
    endToEndId: z.string().min(1).max(200),
    status: z.string().min(1).max(80),
    value: z.number().int().positive(),
    partial: z.boolean().optional()
  }).passthrough().optional(),
  originalTransaction: z.object({
    transactionID: z.string().min(1).max(200).optional(),
    endToEndId: z.string().min(1).max(200).optional(),
    correlationID: z.string().uuid().optional()
  }).passthrough().optional(),
  dispute: z.object({
    status: z.string().min(1).max(80),
    endToEndId: z.string().min(1).max(200),
    transactionID: z.string().min(1).max(200).optional(),
    value: z.number().int().positive()
  }).passthrough().optional()
}).passthrough();

type WooviChargeCompleted = NonNullable<z.infer<typeof webhookEnvelopeSchema>["charge"]>;
type WooviEnvelope = z.infer<typeof webhookEnvelopeSchema>;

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
const CHARGE_COMPLETED_EVENTS = new Set(["OPENPIX:CHARGE_COMPLETED", "WOOVI:CHARGE_COMPLETED"]);
const REFUND_EVENTS = new Set(["PIX_TRANSACTION_REFUND_SENT_CONFIRMED"]);
const DISPUTE_EVENTS = new Set(["OPENPIX:DISPUTE_ACCEPTED", "WOOVI:DISPUTE_ACCEPTED"]);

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

    // Todo evento real exige assinatura RSA valida. Nenhum evento financeiro pode
    // usar a excecao estrita do ping de cadastro.
    const publicKey = this.publicKeyProvider();
    if (!publicKey) {
      throw new AppError(503, "WOOVI_NOT_CONFIGURED", "Webhook Pix nao configurado.");
    }
    if (!verifyWooviSignature(rawPayload, signature, publicKey)) {
      throw new AppError(401, "WOOVI_WEBHOOK_INVALID", "Webhook invalido.");
    }

    const event = parsed.data.event.toUpperCase();
    if (CHARGE_COMPLETED_EVENTS.has(event) && parsed.data.charge) {
      return this.handleCompletedCharge(parsed.data.charge, rawPayload, requestId);
    }

    if (REFUND_EVENTS.has(event)) {
      return this.handleReversal(parsed.data, "refund", rawPayload, requestId);
    }

    // A pagina de tipos usa OPENPIX; o exemplo oficial historico ainda mostra
    // WOOVI. Aceitar ambos evita perder um MED durante a transicao da documentacao.
    if (DISPUTE_EVENTS.has(event)) {
      return this.handleReversal(parsed.data, "chargeback", rawPayload, requestId);
    }

    return { accepted: true, ignored: true };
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
        providerEventId: charge.endToEndId ?? eventId,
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
      const held = "held" in result && result.held;
      const response = {
        accepted: true,
        approved: true,
        alreadyApproved: result.alreadyApproved,
        ...(held ? { held: true, holdReason: result.holdReason } : {})
      };
      await this.finish(key, response);
      return response;
    } catch (error) {
      await prisma.idempotencyKey.updateMany({
        where: { scope: "payment_webhook", key, status: "processing" },
        data: { status: "failed", lockedUntil: null, responseStatus: null, responseBody: Prisma.JsonNull }
      });
      throw error;
    }
  }

  private async handleReversal(
    envelope: WooviEnvelope,
    kind: "refund" | "chargeback",
    rawPayload: string,
    requestId?: string
  ) {
    const transaction = kind === "refund" ? envelope.refundTransaction : envelope.dispute;
    const original = envelope.originalTransaction;
    if (!transaction || transaction.status.toUpperCase() !== (kind === "refund" ? "CONFIRMED" : "ACCEPTED")) {
      return { accepted: true, ignored: true };
    }

    const eventId = transaction.endToEndId;
    const referenceIds = [
      original?.transactionID,
      original?.endToEndId,
      kind === "chargeback" ? envelope.dispute?.transactionID : undefined,
      eventId
    ].filter((value): value is string => Boolean(value));
    const key = `woovi:${envelope.event.toUpperCase()}:${eventId}`;
    const acquired = await this.acquire(key, referenceIds.join(":"), eventId);
    if (!acquired) return { accepted: true, duplicate: true };

    try {
      const payment = await prisma.payment.findFirst({
        where: {
          provider: "woovi",
          OR: [
            ...referenceIds.map((value) => ({ providerTxid: value })),
            ...referenceIds.map((value) => ({ providerEventId: value })),
            ...(original?.correlationID ? [{ orderId: original.correlationID }] : [])
          ]
        }
      });
      if (!payment) {
        await this.finish(key, { accepted: true, ignored: true, reason: "payment_not_found" });
        return { accepted: true, ignored: true, reason: "payment_not_found" };
      }

      const result = await ordersService.reversePaymentFromVerifiedWebhook({
        paymentId: payment.id,
        kind,
        providerEventId: eventId,
        rawProviderStatus: envelope.event,
        providerPayloadHash: hashRequest(rawPayload),
        requestId,
        metadata: {
          provider: "woovi",
          event: envelope.event,
          eventId,
          referenceIds,
          amountCents: transaction.value,
          partial: kind === "refund" ? (envelope.refundTransaction?.partial ?? null) : null,
          source: "rsa_verified_webhook"
        }
      });
      const response = { accepted: true, reversed: true, ...result };
      await this.finish(key, response);
      return response;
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
