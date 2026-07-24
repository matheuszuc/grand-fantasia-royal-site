import { env } from "../../config/env.js";
import { AppError } from "../../utils/safe-error.js";
import { asaasPaymentProvider } from "./providers/asaas-payment-provider.js";
import { interPixService } from "./providers/inter/inter-pix.service.js";
import type { PaymentProvider, PaymentProviderName } from "./payment-provider.types.js";

const providers: Record<PaymentProviderName, PaymentProvider> = {
  asaas: asaasPaymentProvider,
  inter: interPixService
};

export function getPaymentProvider(name: PaymentProviderName = env.PAYMENT_PROVIDER) {
  const provider = providers[name];
  if (!provider) {
    throw new AppError(503, "PAYMENT_PROVIDER_UNAVAILABLE", "Pagamento Pix indisponível no momento.");
  }
  return provider;
}

export function getPaymentProviderForStoredPayment(provider: string) {
  if (provider !== "asaas" && provider !== "inter") {
    return null;
  }
  return providers[provider];
}
