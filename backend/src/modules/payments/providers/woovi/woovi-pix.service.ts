import { env } from "../../../../config/env.js";
import { AppError } from "../../../../utils/safe-error.js";
import type { CreatePixChargeInput, NormalizedPaymentStatus, PaymentProvider, PixCharge } from "../../payment-provider.types.js";
import { WooviHttpClient } from "./woovi-http-client.js";

type WooviCharge = {
  correlationID?: string;
  transactionID?: string;
  paymentLinkID?: string;
  status?: string;
  value?: number;
  brCode?: string;
  qrCodeImage?: string;
  expiresDate?: string;
};

type WooviChargeResponse = WooviCharge & {
  charge?: WooviCharge;
};

export function getMissingWooviConfig(config: { WOOVI_APP_ID?: string } = env) {
  return config.WOOVI_APP_ID ? [] : ["WOOVI_APP_ID"];
}

function normalizeStatus(status?: string): NormalizedPaymentStatus {
  switch ((status ?? "").toUpperCase()) {
    case "COMPLETED": return "approved";
    case "ACTIVE": return "pending";
    case "EXPIRED": return "expired";
    case "CANCELLED":
    case "CANCELED": return "cancelled";
    case "ERROR":
    case "FAILED": return "failed";
    default: return "unknown";
  }
}

function validDate(value?: string) {
  if (!value) return null;
  const parsed = new Date(value);
  return Number.isNaN(parsed.getTime()) ? null : parsed;
}

function toPixCharge(response: WooviChargeResponse, fallbackCorrelationId: string): PixCharge {
  const charge = response.charge ?? response;
  const providerCorrelationID = charge.correlationID ?? response.correlationID ?? null;
  const correlationID = providerCorrelationID ?? fallbackCorrelationId;
  const transactionID = charge.transactionID ?? response.transactionID ?? null;

  return {
    provider: "woovi",
    // correlationID e o ID do Order e permanece estavel entre retries.
    providerPaymentId: correlationID,
    providerTransactionId: transactionID,
    txid: transactionID,
    locationId: charge.paymentLinkID ?? response.paymentLinkID ?? null,
    status: normalizeStatus(charge.status ?? response.status),
    statusDetail: charge.status ?? response.status ?? null,
    amountCents: Number.isSafeInteger(charge.value) ? charge.value! : null,
    currency: "BRL",
    externalReference: correlationID,
    pixCopiaECola: charge.brCode ?? response.brCode ?? null,
    qrCodeImage: charge.qrCodeImage ?? response.qrCodeImage ?? null,
    expiresAt: validDate(charge.expiresDate ?? response.expiresDate),
    // correlationIDFromProvider=false: a Woovi nao ecoou o ID e o valor acima e
    // apenas o identificador consultado. Reconciliacoes exigem o eco real.
    metadata: { correlationID, transactionID, correlationIDFromProvider: providerCorrelationID !== null }
  };
}

export class WooviPixService implements PaymentProvider {
  readonly provider = "woovi" as const;
  private client: Pick<WooviHttpClient, "request"> | null = null;

  constructor(
    private readonly configProvider = () => ({ WOOVI_APP_ID: env.WOOVI_APP_ID }),
    private readonly clientFactory = (): Pick<WooviHttpClient, "request"> => new WooviHttpClient()
  ) {}

  isEnabled() {
    return getMissingWooviConfig(this.configProvider()).length === 0;
  }

  private getClient() {
    return this.client ??= this.clientFactory();
  }

  async createPixCharge(input: CreatePixChargeInput) {
    if (!this.isEnabled()) {
      throw new AppError(503, "WOOVI_NOT_CONFIGURED", "Pagamento Pix nao configurado.");
    }
    if (input.currency !== "BRL" || !Number.isSafeInteger(input.amountCents) || input.amountCents <= 0) {
      throw new AppError(400, "BAD_REQUEST", "Valor ou moeda indisponivel para Pix.");
    }

    try {
      const response = await this.getClient().request<WooviChargeResponse>("api/v1/charge", {
        method: "POST",
        // CPF, nome e e-mail nao sao necessarios para a cobranca Pix simples.
        body: { value: input.amountCents, correlationID: input.orderId }
      });
      return toPixCharge(response, input.orderId);
    } catch (error) {
      // correlationID e unico e estavel: em falha ambigua, consulta a mesma cobranca
      // em vez de criar outra.
      if (error instanceof AppError && ["WOOVI_TIMEOUT", "WOOVI_CHARGE_CREATION_FAILED", "PAYMENT_PROVIDER_UNAVAILABLE"].includes(error.code)) {
        try {
          return await this.getPixCharge({ providerPaymentId: input.orderId });
        } catch {
          throw error;
        }
      }
      throw error;
    }
  }

  async getPixCharge(input: { providerPaymentId?: string | null; txid?: string | null; timeoutMs?: number }) {
    const identifier = input.providerPaymentId ?? input.txid;
    if (!identifier || identifier.length > 200) {
      throw new AppError(404, "WOOVI_CHARGE_NOT_FOUND", "Cobranca Pix nao encontrada.");
    }
    const response = await this.getClient().request<WooviChargeResponse>(
      `api/v1/charge/${encodeURIComponent(identifier)}`,
      { retrySafe: true, timeoutMs: input.timeoutMs }
    );
    return toPixCharge(response, identifier);
  }
}

export const wooviPixService = new WooviPixService();
