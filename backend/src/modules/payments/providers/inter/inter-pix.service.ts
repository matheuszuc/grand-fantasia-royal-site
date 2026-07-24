import { createHash } from "node:crypto";

import QRCode from "qrcode";

import { env } from "../../../../config/env.js";
import { AppError } from "../../../../utils/safe-error.js";
import type { CreatePixChargeInput, NormalizedPaymentStatus, PaymentProvider, PixCharge } from "../../payment-provider.types.js";
import { InterHttpClient } from "./inter-http-client.js";

type InterCharge = {
  calendario?: { criacao?: string; expiracao?: number };
  txid?: string;
  status?: string;
  loc?: { id?: number; location?: string };
  location?: string;
  valor?: { original?: string };
  pixCopiaECola?: string;
  qrCode?: string;
  pix?: Array<{ endToEndId?: string; txid?: string; valor?: string; horario?: string }>;
};

export function getMissingInterConfig(config: {
  INTER_CLIENT_ID?: string; INTER_CLIENT_SECRET?: string; INTER_CERT_PATH?: string;
  INTER_KEY_PATH?: string; INTER_PIX_KEY?: string;
} = env) {
  return (["INTER_CLIENT_ID", "INTER_CLIENT_SECRET", "INTER_CERT_PATH", "INTER_KEY_PATH", "INTER_PIX_KEY"] as const)
    .filter((key) => !config[key]);
}

export function buildInterTxid(paymentId: string) {
  return `GFR${createHash("sha256").update(paymentId).digest("hex").slice(0, 32)}`;
}

function centsToDecimal(amountCents: number) {
  if (!Number.isSafeInteger(amountCents) || amountCents <= 0) throw new AppError(400, "BAD_REQUEST", "Valor inválido para Pix.");
  return `${Math.floor(amountCents / 100)}.${String(amountCents % 100).padStart(2, "0")}`;
}

function decimalToCents(value?: string) {
  if (!value || !/^\d+\.\d{2}$/.test(value)) return null;
  const [whole, fraction] = value.split(".");
  const result = Number(whole) * 100 + Number(fraction);
  return Number.isSafeInteger(result) ? result : null;
}

function normalizeStatus(charge: InterCharge): NormalizedPaymentStatus {
  if ((charge.pix?.length ?? 0) > 0) return "approved";
  switch ((charge.status ?? "").toUpperCase()) {
    case "CONCLUIDA": return "approved";
    case "ATIVA": return "pending";
    case "REMOVIDA_PELO_USUARIO_RECEBEDOR":
    case "REMOVIDA_PELO_PSP": return "cancelled";
    default: return "unknown";
  }
}

function expiry(charge: InterCharge) {
  if (!charge.calendario?.criacao || !charge.calendario.expiracao) return null;
  const created = new Date(charge.calendario.criacao);
  return Number.isNaN(created.getTime()) ? null : new Date(created.getTime() + charge.calendario.expiracao * 1000);
}

async function toPixCharge(charge: InterCharge): Promise<PixCharge> {
  const payload = charge.pixCopiaECola ?? charge.qrCode ?? null;
  return {
    provider: "inter",
    providerPaymentId: charge.txid ?? "",
    providerTransactionId: charge.pix?.[0]?.endToEndId ?? null,
    txid: charge.txid ?? null,
    locationId: charge.loc?.id === undefined ? null : String(charge.loc.id),
    status: normalizeStatus(charge),
    statusDetail: charge.status ?? null,
    amountCents: decimalToCents(charge.valor?.original ?? charge.pix?.[0]?.valor),
    currency: "BRL",
    externalReference: null,
    pixCopiaECola: payload,
    qrCodeImage: payload ? await QRCode.toDataURL(payload, { errorCorrectionLevel: "M", margin: 2, width: 360 }) : null,
    expiresAt: expiry(charge)
  };
}

export class InterPixService implements PaymentProvider {
  readonly provider = "inter" as const;
  private client: InterHttpClient | null = null;

  isEnabled() { return getMissingInterConfig().length === 0; }
  private getClient() { return this.client ??= new InterHttpClient(); }

  async createPixCharge(input: CreatePixChargeInput) {
    if (getMissingInterConfig().length > 0) throw new AppError(503, "INTER_NOT_CONFIGURED", "Banco Inter não configurado.");
    if (input.currency !== "BRL") throw new AppError(400, "BAD_REQUEST", "Moeda indisponível para Pix.");
    const txid = buildInterTxid(input.paymentId);
    const url = `${env.INTER_BASE_URL}/pix/v2/cob/${txid}`;
    try {
      const charge = await this.getClient().request<InterCharge>(url, {
        method: "PUT",
        body: {
          calendario: { expiracao: env.INTER_PIX_EXPIRATION_SECONDS },
          devedor: input.payerCpfCnpj ? { cpf: input.payerCpfCnpj, nome: input.payerName.slice(0, 200) } : undefined,
          valor: { original: centsToDecimal(input.amountCents), modalidadeAlteracao: 0 },
          chave: env.INTER_PIX_KEY,
          solicitacaoPagador: `Grand Fantasia Royal ${input.orderNumber}`.slice(0, 140),
          infoAdicionais: [{ nome: "Pedido", valor: input.orderNumber }]
        }
      });
      return toPixCharge({ ...charge, txid: charge.txid ?? txid });
    } catch (error) {
      // PUT uses a stable txid. After an ambiguous timeout/network failure, reconcile
      // that same txid; never create a second charge or switch provider automatically.
      if (error instanceof AppError && ["INTER_TIMEOUT", "PAYMENT_PROVIDER_UNAVAILABLE"].includes(error.code)) {
        try { return await this.getPixCharge({ txid }); } catch { throw error; }
      }
      throw error;
    }
  }

  async getPixCharge(input: { providerPaymentId?: string | null; txid?: string | null }) {
    const txid = input.txid ?? input.providerPaymentId;
    if (!txid || !/^[a-zA-Z0-9]{26,35}$/.test(txid)) throw new AppError(404, "INTER_CHARGE_NOT_FOUND", "Cobrança Pix não encontrada.");
    const charge = await this.getClient().request<InterCharge>(`${env.INTER_BASE_URL}/pix/v2/cob/${txid}`, { retrySafe: true });
    return toPixCharge({ ...charge, txid: charge.txid ?? txid });
  }

  async configureWebhook(input: { webhookUrl: string }) {
    if (!env.INTER_PIX_KEY) throw new AppError(503, "INTER_NOT_CONFIGURED", "Banco Inter não configurado.");
    await this.getClient().request(`${env.INTER_BASE_URL}/pix/v2/webhook/${encodeURIComponent(env.INTER_PIX_KEY)}`, {
      method: "PUT",
      body: { webhookUrl: input.webhookUrl }
    });
  }
}

export const interPixService = new InterPixService();
