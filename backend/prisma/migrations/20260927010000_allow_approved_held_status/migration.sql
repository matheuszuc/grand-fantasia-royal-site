-- Allow "approved_held" on orders and payments.
--
-- approvePaymentFromVerifiedWebhook holds confirmed payments that cannot be
-- delivered yet (user suspended/deleted or e-mail not verified) by writing
-- status "approved_held" on both rows. The original CHECKs never included it,
-- so Postgres aborted the whole approval transaction. Every existing status is
-- kept; only "approved_held" is added.
ALTER TABLE "orders" DROP CONSTRAINT "orders_status_check";

ALTER TABLE "orders"
ADD CONSTRAINT "orders_status_check"
CHECK (
  "status" IN (
    'pending_payment',
    'paid',
    'fulfilled',
    'expired',
    'cancelled',
    'refunded',
    'chargeback',
    'failed',
    'approved_held'
  )
);

ALTER TABLE "payments" DROP CONSTRAINT "payments_status_check";

ALTER TABLE "payments"
ADD CONSTRAINT "payments_status_check"
CHECK (
  "status" IN (
    'pending',
    'processing',
    'approved',
    'approved_held',
    'rejected',
    'expired',
    'cancelled',
    'refunded',
    'chargeback',
    'disputed',
    'failed'
  )
);
