import { AppError } from "../../utils/safe-error.js";
import { interPixService } from "./providers/inter/inter-pix.service.js";
import type { PaymentProvider, PaymentProviderName } from "./payment-provider.types.js";

const providers: Record<PaymentProviderName, PaymentProvider> = {
  inter: interPixService
};

/**
 * Inter Pix is the only live payment provider. The `name` parameter is kept
 * for call-site compatibility but always resolves to Inter now.
 */
export function getPaymentProvider(name: PaymentProviderName = "inter") {
  const provider = providers[name];
  if (!provider) {
    throw new AppError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Pagamento Pix indisponível no momento.");
  }
  return provider;
}

/**
 * Resolves a provider for a stored (possibly historical) payment row.
 * Historical payments made through the now-removed Asaas integration
 * cannot be live re-verified anymore, so this returns null for them —
 * callers already handle a null provider gracefully.
 */
export function getPaymentProviderForStoredPayment(provider: string) {
  if (provider !== "inter") {
    return null;
  }
  return providers[provider];
}
