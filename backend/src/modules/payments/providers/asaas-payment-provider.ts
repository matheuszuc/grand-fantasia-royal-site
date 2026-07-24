import { asaasPixService } from "./asaas-pix.service.js";
import type { CreatePixChargeInput, PaymentProvider, PixCharge } from "../payment-provider.types.js";

export const asaasPaymentProvider: PaymentProvider = {
  provider: "asaas",
  isEnabled: () => asaasPixService.isConfigured(),
  async createPixCharge(input: CreatePixChargeInput): Promise<PixCharge | null> {
    const charge = await asaasPixService.createPixPayment(input);
    if (!charge) return null;
    return {
      provider: "asaas",
      providerPaymentId: charge.providerPaymentId,
      providerTransactionId: charge.providerTransactionId,
      txid: null,
      locationId: null,
      status: charge.status,
      statusDetail: charge.statusDetail,
      amountCents: input.amountCents,
      currency: input.currency,
      externalReference: input.orderNumber,
      pixCopiaECola: charge.pixCopiaECola,
      qrCodeImage: charge.qrCodeImage,
      expiresAt: charge.expiresAt,
      metadata: { asaasCustomerId: charge.asaasCustomerId }
    };
  },
  async getPixCharge(input): Promise<PixCharge> {
    const charge = await asaasPixService.getProviderOrder(input.providerPaymentId ?? "");
    return {
      provider: "asaas",
      ...charge,
      txid: null,
      locationId: null,
      pixCopiaECola: null,
      qrCodeImage: null,
      expiresAt: null
    };
  }
};
