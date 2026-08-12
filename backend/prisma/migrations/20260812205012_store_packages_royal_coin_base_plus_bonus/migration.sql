-- Adiciona bonus_amount (informativo, exibido separado do total na loja).
-- up_amount continua sendo o TOTAL creditado (base + bonus) e e o unico valor
-- usado pela logica de credito (orders.service -> rewardAmount = storePackage.upAmount).
ALTER TABLE "store_packages" ADD COLUMN "bonus_amount" INTEGER NOT NULL DEFAULT 0;
ALTER TABLE "store_packages" ADD CONSTRAINT "store_packages_bonus_amount_check" CHECK ("bonus_amount" >= 0);

-- Substitui por completo os pacotes antigos da Loja de Royal Coin pelos 10 novos pacotes.
DELETE FROM "store_packages";

INSERT INTO "store_packages" ("id", "code", "name", "up_amount", "bonus_amount", "price_cents", "currency", "is_active", "display_order", "metadata", "updated_at")
VALUES
  (gen_random_uuid(), 'royal_coin_100',   '100 Royal Coin',      100,    0,    100,    'BRL', true, 1,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_1000',  '1.000 Royal Coin',    1000,   0,    1000,   'BRL', true, 2,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_1600',  '1.600 Royal Coin',    1600,   100,  1500,   'BRL', true, 3,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_2700',  '2.700 Royal Coin',    2700,   200,  2500,   'BRL', true, 4,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_5300',  '5.300 Royal Coin',    5300,   300,  5000,   'BRL', true, 5,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_10500', '10.500 Royal Coin',   10500,  500,  10000,  'BRL', true, 6,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_21000', '21.000 Royal Coin',   21000,  1000, 20000,  'BRL', true, 7,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_31500', '31.500 Royal Coin',   31500,  1500, 30000,  'BRL', true, 8,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_37000', '37.000 Royal Coin',   37000,  2000, 35000,  'BRL', true, 9,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_44000', '44.000 Royal Coin',   44000,  4000, 40000,  'BRL', true, 10, '{}', CURRENT_TIMESTAMP);
