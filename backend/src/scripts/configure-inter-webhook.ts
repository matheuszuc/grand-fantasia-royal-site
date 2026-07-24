import { env } from "../config/env.js";
import { interPixService } from "../modules/payments/providers/inter/inter-pix.service.js";

if (env.PAYMENT_PROVIDER !== "inter") throw new Error("PAYMENT_PROVIDER deve ser inter para configurar o webhook.");
if (!env.INTER_WEBHOOK_URL?.startsWith("https://")) throw new Error("INTER_WEBHOOK_URL HTTPS é obrigatória.");
await interPixService.configureWebhook?.({ webhookUrl: env.INTER_WEBHOOK_URL });
console.log("Webhook Pix do Inter configurado com sucesso.");
