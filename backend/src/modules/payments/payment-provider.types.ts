export type PaymentProviderName = "woovi";

/**
 * Historical stored-payment provider values. "asaas" is no longer a live
 * integration (removed) but old rows in the Payment table may still carry
 * it, so callers reading/displaying historical data should accept it.
 */
export type StoredPaymentProviderName = PaymentProviderName | "inter" | "asaas";

export type NormalizedPaymentStatus =
  | "pending"
  | "approved"
  | "expired"
  | "cancelled"
  | "failed"
  | "unknown"
  | "not_found";

export type CreatePixChargeInput = {
  paymentId: string;
  orderId: string;
  orderNumber: string;
  amountCents: number;
  currency: string;
  payerEmail: string;
  payerName: string;
  payerCpfCnpj?: string | null;
  existingCustomerId?: string | null;
  expiresAt: Date | null;
  idempotencyKey: string;
};

export type PixCharge = {
  provider: PaymentProviderName;
  providerPaymentId: string;
  providerTransactionId: string | null;
  txid: string | null;
  locationId: string | null;
  status: NormalizedPaymentStatus;
  statusDetail: string | null;
  amountCents: number | null;
  currency: string | null;
  externalReference: string | null;
  pixCopiaECola: string | null;
  qrCodeImage: string | null;
  expiresAt: Date | null;
  metadata?: Record<string, string | number | boolean | null>;
};

export interface PaymentProvider {
  readonly provider: PaymentProviderName;
  isEnabled(): boolean;
  createPixCharge(input: CreatePixChargeInput): Promise<PixCharge | null>;
  getPixCharge(input: { providerPaymentId?: string | null; txid?: string | null }): Promise<PixCharge>;
  cancelPixCharge?(input: { providerPaymentId?: string | null; txid?: string | null }): Promise<PixCharge>;
  refundPayment?(input: { providerPaymentId?: string | null; txid?: string | null; endToEndId: string; amountCents: number; refundId: string }): Promise<unknown>;
  configureWebhook?(input: { webhookUrl: string }): Promise<void>;
}
