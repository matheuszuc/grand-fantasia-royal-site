UPDATE "store_packages"
SET "name" = '1.000 Royal Coin',
    "up_amount" = 1000,
    "price_cents" = 1000,
    "currency" = 'BRL',
    "is_active" = true,
    "display_order" = 1,
    "updated_at" = CURRENT_TIMESTAMP
WHERE "id" = '00000000-0000-0000-0000-000000000101'::uuid
  AND "code" = 'ap_100';
