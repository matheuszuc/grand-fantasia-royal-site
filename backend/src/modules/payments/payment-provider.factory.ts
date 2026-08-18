import { AppError } from "../../utils/safe-error.js";
import { wooviPixService } from "./providers/woovi/woovi-pix.service.js";
import type { PaymentProvider, PaymentProviderName } from "./payment-provider.types.js";

const providers: Record<PaymentProviderName, PaymentProvider> = {
  woovi: wooviPixService
};

/**
 * Woovi Pix is the only live payment provider.
 */
export function getPaymentProvider(name: PaymentProviderName = "woovi") {
  const provider = providers[name];
  if (!provider) {
    throw new AppError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Pagamento Pix indisponível no momento.");
  }
  return provider;
}

/**
 * Resolves a provider for a stored (possibly historical) payment row.
 * Historical payments made through the removed Inter and Asaas integrations
 * cannot be live re-verified anymore, so this returns null for them —
 * callers already handle a null provider gracefully.
 */
export function getPaymentProviderForStoredPayment(provider: string) {
  if (provider !== "woovi") {
    return null;
  }
  return providers[provider];
}
