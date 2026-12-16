-- Cada campanha tem seu proprio id. Pedidos e resgates antigos continuam
-- vinculados ao cupom original, inclusive se a cobranca ainda estiver pendente.
BEGIN;

UPDATE "coupons"
SET "code" = 'ROYAL10_2026_10', "active" = false, "updated_at" = now() AT TIME ZONE 'UTC'
WHERE "code" = 'ROYAL10';

-- Datas em UTC. O limite exclusivo equivale a 26/12 00:00 em Brasilia.
INSERT INTO "coupons" ("id", "code", "discount_percent", "active", "valid_from",
                       "valid_until", "max_uses_per_user", "applies_to", "updated_at")
VALUES (gen_random_uuid(), 'ROYAL10', 10, true, TIMESTAMP '2026-12-15 03:00:00',
        TIMESTAMP '2026-12-26 03:00:00', 1, 'ROYAL_COIN', now() AT TIME ZONE 'UTC');

COMMIT;
