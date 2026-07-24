import { prisma } from "../database/prisma.js";
import { hashRequest } from "../modules/idempotency/idempotency.utils.js";
import { ordersService } from "../modules/orders/orders.service.js";
import { interPixService } from "../modules/payments/providers/inter/inter-pix.service.js";

const now = new Date();
const payments = await prisma.payment.findMany({
  where: { provider: "inter", status: { in: ["pending", "processing"] }, providerTxid: { not: null }, createdAt: { gte: new Date(now.getTime() - 48 * 3600_000) } },
  orderBy: { createdAt: "asc" },
  take: 50,
  include: { order: true }
});

let approved = 0; let expired = 0; let pending = 0; let failed = 0;
for (const payment of payments) {
  try {
    const charge = await interPixService.getPixCharge({ txid: payment.providerTxid });
    if (charge.status === "approved" && charge.amountCents === payment.amountCents && charge.currency === payment.currency) {
      await ordersService.approvePaymentFromVerifiedWebhook({
        paymentId: payment.id, providerPaymentId: charge.providerPaymentId,
        providerEventId: `reconcile:${charge.providerTransactionId ?? charge.txid}`,
        rawProviderStatus: charge.statusDetail ?? charge.status, providerPayloadHash: hashRequest(charge),
        metadata: { provider: "inter", source: "bounded_reconciliation" }
      });
      approved += 1;
    } else if ((charge.expiresAt && charge.expiresAt <= now) || payment.expiresAt && payment.expiresAt <= now) {
      await prisma.$transaction([
        prisma.payment.update({ where: { id: payment.id }, data: { status: "expired", rawProviderStatus: charge.statusDetail ?? charge.status, failedAt: now } }),
        prisma.order.update({ where: { id: payment.orderId }, data: { status: "expired" } })
      ]);
      expired += 1;
    } else pending += 1;
  } catch { failed += 1; }
}
console.log({ scanned: payments.length, approved, expired, pending, failed });
await prisma.$disconnect();
