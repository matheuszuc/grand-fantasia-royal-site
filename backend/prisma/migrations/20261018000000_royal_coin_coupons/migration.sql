-- Cupons de desconto da Loja de Royal Coin. O desconto reduz apenas o valor cobrado;
-- o Royal Coin entregue (rewardAmount) continua integral. Uso unico por conta do site:
-- no maximo UMA redemption reserved/consumed por (cupom, usuario), garantida pelo banco.
CREATE TABLE "coupons" (
  "id" UUID NOT NULL,
  "code" TEXT NOT NULL,
  "discount_percent" INTEGER NOT NULL,
  "active" BOOLEAN NOT NULL DEFAULT true,
  "valid_from" TIMESTAMP(3) NOT NULL,
  "valid_until" TIMESTAMP(3) NOT NULL,
  "max_uses_per_user" INTEGER NOT NULL DEFAULT 1,
  "applies_to" TEXT NOT NULL DEFAULT 'ROYAL_COIN',
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coupons_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupons_code_normalized" CHECK ("code" = upper(btrim("code")) AND length("code") BETWEEN 1 AND 40),
  CONSTRAINT "coupons_discount_percent_range" CHECK ("discount_percent" BETWEEN 1 AND 99),
  CONSTRAINT "coupons_validity_window" CHECK ("valid_until" > "valid_from"),
  CONSTRAINT "coupons_single_use_per_user" CHECK ("max_uses_per_user" = 1),
  CONSTRAINT "coupons_applies_to_known" CHECK ("applies_to" IN ('ROYAL_COIN'))
);
CREATE UNIQUE INDEX "coupons_code_key" ON "coupons"("code");

CREATE TABLE "coupon_redemptions" (
  "id" UUID NOT NULL,
  "coupon_id" UUID NOT NULL,
  "user_id" UUID NOT NULL,
  "order_id" UUID NOT NULL,
  "status" TEXT NOT NULL DEFAULT 'reserved',
  "discount_cents" INTEGER NOT NULL,
  "reserved_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "consumed_at" TIMESTAMP(3),
  "released_at" TIMESTAMP(3),
  "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
  "updated_at" TIMESTAMP(3) NOT NULL,
  CONSTRAINT "coupon_redemptions_pkey" PRIMARY KEY ("id"),
  CONSTRAINT "coupon_redemptions_status_known" CHECK ("status" IN ('reserved', 'consumed', 'released')),
  CONSTRAINT "coupon_redemptions_discount_positive" CHECK ("discount_cents" > 0)
);
CREATE UNIQUE INDEX "coupon_redemptions_order_id_key" ON "coupon_redemptions"("order_id");
CREATE INDEX "coupon_redemptions_user_id_idx" ON "coupon_redemptions"("user_id");
-- Regra central: impede dois usos ativos do mesmo cupom pela mesma conta, inclusive
-- com compras simultaneas em pacotes diferentes (locks Pix distintos).
CREATE UNIQUE INDEX "coupon_redemptions_one_active_per_user"
  ON "coupon_redemptions"("coupon_id", "user_id") WHERE "status" IN ('reserved', 'consumed');

ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_coupon_id_fkey"
  FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_user_id_fkey"
  FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "coupon_redemptions" ADD CONSTRAINT "coupon_redemptions_order_id_fkey"
  FOREIGN KEY ("order_id") REFERENCES "orders"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- Pedido guarda o preco de tabela e o desconto; amount_cents segue sendo o valor
-- final cobrado (o que a Woovi deve receber e o que a receita soma).
ALTER TABLE "orders" ADD COLUMN "original_amount_cents" INTEGER;
ALTER TABLE "orders" ADD COLUMN "discount_cents" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "orders" ADD COLUMN "coupon_id" UUID;
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_id_fkey"
  FOREIGN KEY ("coupon_id") REFERENCES "coupons"("id") ON DELETE RESTRICT ON UPDATE CASCADE;
ALTER TABLE "orders" ADD CONSTRAINT "orders_coupon_amounts_consistent" CHECK (
  ("coupon_id" IS NULL AND "discount_cents" = 0) OR
  ("coupon_id" IS NOT NULL AND "original_amount_cents" IS NOT NULL AND "discount_cents" > 0
    AND "amount_cents" = "original_amount_cents" - "discount_cents" AND "amount_cents" > 0)
);
CREATE INDEX "orders_coupon_id_idx" ON "orders"("coupon_id");

-- ROYAL10: 10% em qualquer pacote de Royal Coin, valido por 2 dias a partir do deploy.
INSERT INTO "coupons" ("id", "code", "discount_percent", "active", "valid_from", "valid_until", "max_uses_per_user", "applies_to", "updated_at")
VALUES (gen_random_uuid(), 'ROYAL10', 10, true,
  (now() AT TIME ZONE 'UTC'), (now() AT TIME ZONE 'UTC') + interval '2 days', 1, 'ROYAL_COIN', (now() AT TIME ZONE 'UTC'))
ON CONFLICT ("code") DO NOTHING;
