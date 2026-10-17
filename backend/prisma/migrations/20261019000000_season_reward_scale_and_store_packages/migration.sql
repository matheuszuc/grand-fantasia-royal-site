-- Nova temporada: Escala de Recompensas (limites, caixas e conteudo exibido) e
-- pacotes da Loja de Royal Coin. Somente dados; idempotente (pode rodar de novo).
--
-- Escala: atualiza os 7 ranks por code, mantendo UUIDs e claims historicos. A
-- entrega de cada rank continua sendo SOMENTE a caixa da opcao A (box_item_id) x1;
-- reward_option_contents e apenas exibicao.
--
-- Loja: pedidos ja criados guardam amount_cents/reward_amount no proprio pedido e
-- sao creditados por esses valores. O pacote de R$ 300 ganha code novo
-- (royal_coin_32000) para que o reuso de Pix pendente (que casa por package_id +
-- amount_cents) nunca devolva uma cobranca antiga de 31.500 RC para compra nova.
-- Pacotes retirados sao desativados, nunca apagados.
BEGIN;

CREATE TEMP TABLE season_scale_ranks (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, required_up_total INTEGER NOT NULL,
  box_item_id INTEGER NOT NULL, display_order INTEGER NOT NULL
) ON COMMIT DROP;
INSERT INTO season_scale_ranks VALUES
  ('rank_1', 'Rank 1', 3000, 62573, 1),
  ('rank_2', 'Rank 2', 6000, 62574, 2),
  ('rank_3', 'Rank 3', 9000, 62575, 3),
  ('rank_4', 'Rank 4', 13000, 62576, 4),
  ('rank_5', 'Rank 5', 17000, 62577, 5),
  ('rank_6', 'Rank 6', 23000, 62578, 6),
  ('rank_7', 'Rank 7', 30000, 62579, 7);

INSERT INTO reward_tiers (id, code, name, required_up_total, box_game_item_id, display_order, is_active, updated_at)
SELECT gen_random_uuid(), code, name, required_up_total, box_item_id, display_order, true, CURRENT_TIMESTAMP
FROM season_scale_ranks
ON CONFLICT (code) DO UPDATE SET
  required_up_total = EXCLUDED.required_up_total,
  box_game_item_id = EXCLUDED.box_game_item_id,
  display_order = EXCLUDED.display_order,
  is_active = true,
  updated_at = CURRENT_TIMESTAMP;

UPDATE reward_tier_options o SET is_active = false, updated_at = CURRENT_TIMESTAMP
FROM reward_tiers t JOIN season_scale_ranks r ON r.code = t.code
WHERE o.reward_tier_id = t.id AND o.option_key <> 'A' AND o.is_active;

INSERT INTO reward_tier_options (id, reward_tier_id, option_key, label, box_item_id, is_active, display_order, updated_at)
SELECT gen_random_uuid(), t.id, 'A', 'Opcao A', r.box_item_id, true, 1, CURRENT_TIMESTAMP
FROM reward_tiers t JOIN season_scale_ranks r ON r.code = t.code
ON CONFLICT (reward_tier_id, option_key) DO UPDATE SET
  box_item_id = EXCLUDED.box_item_id,
  is_active = true,
  display_order = 1,
  updated_at = CURRENT_TIMESTAMP;

CREATE TEMP TABLE season_scale_contents (
  code TEXT NOT NULL, item_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL, display_order INTEGER NOT NULL
) ON COMMIT DROP;
INSERT INTO season_scale_contents VALUES
  ('rank_1', 62559, 1, 1), ('rank_1', 40189, 3, 2), ('rank_1', 41539, 5, 3), ('rank_1', 41540, 5, 4),
  ('rank_1', 40184, 5, 5), ('rank_1', 40687, 2, 6), ('rank_1', 40371, 3, 7),
  ('rank_2', 62730, 6, 1), ('rank_2', 40189, 3, 2), ('rank_2', 41539, 5, 3), ('rank_2', 41540, 5, 4),
  ('rank_2', 40184, 5, 5), ('rank_2', 40687, 3, 6), ('rank_2', 40371, 2, 7),
  ('rank_3', 40362, 50, 1), ('rank_3', 62731, 1, 2), ('rank_3', 62732, 6, 3), ('rank_3', 62733, 4, 4),
  ('rank_3', 41197, 100, 5), ('rank_3', 43852, 100, 6), ('rank_3', 41495, 6, 7),
  ('rank_4', 40362, 50, 1), ('rank_4', 62565, 1, 2), ('rank_4', 62734, 3, 3), ('rank_4', 62735, 1, 4),
  ('rank_4', 62582, 1, 5), ('rank_4', 62587, 1, 6), ('rank_4', 1009, 6, 7), ('rank_4', 42170, 150, 8),
  ('rank_5', 40362, 75, 1), ('rank_5', 62736, 6, 2), ('rank_5', 62737, 6, 3), ('rank_5', 62582, 2, 4),
  ('rank_5', 62587, 2, 5), ('rank_5', 42170, 200, 6), ('rank_5', 62739, 1, 7),
  ('rank_6', 40362, 100, 1), ('rank_6', 1958, 5, 2), ('rank_6', 60104, 1, 3), ('rank_6', 62582, 2, 4),
  ('rank_6', 62587, 2, 5), ('rank_6', 42170, 250, 6), ('rank_6', 1975, 1, 7), ('rank_6', 1976, 1, 8),
  ('rank_7', 62738, 1, 1), ('rank_7', 1005, 1, 2), ('rank_7', 1971, 1, 3), ('rank_7', 62569, 1, 4);

DELETE FROM reward_option_contents c USING reward_tier_options o, reward_tiers t, season_scale_ranks r
WHERE c.reward_option_id = o.id AND o.reward_tier_id = t.id
  AND t.code = r.code AND o.option_key = 'A';

INSERT INTO reward_option_contents (id, reward_option_id, item_id, quantity, display_order, updated_at)
SELECT gen_random_uuid(), o.id, c.item_id, c.quantity, c.display_order, CURRENT_TIMESTAMP
FROM season_scale_contents c
JOIN reward_tiers t ON t.code = c.code
JOIN reward_tier_options o ON o.reward_tier_id = t.id AND o.option_key = 'A';

-- up_amount = total creditado (base + bonus); bonus_amount = so exibicao.
INSERT INTO store_packages (id, code, name, up_amount, bonus_amount, price_cents, currency, is_active, display_order, metadata, updated_at)
VALUES
  (gen_random_uuid(), 'royal_coin_100',   '100 Royal Coin',    100,   0,    100,   'BRL', true, 1,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_1000',  '1.000 Royal Coin',  1000,  0,    1000,  'BRL', true, 2,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_1600',  '1.600 Royal Coin',  1600,  100,  1500,  'BRL', true, 3,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_2700',  '2.700 Royal Coin',  2700,  200,  2500,  'BRL', true, 4,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_5300',  '5.300 Royal Coin',  5300,  300,  5000,  'BRL', true, 5,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_10500', '10.500 Royal Coin', 10500, 500,  10000, 'BRL', true, 6,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_15750', '15.750 Royal Coin', 15750, 750,  15000, 'BRL', true, 7,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_21000', '21.000 Royal Coin', 21000, 1000, 20000, 'BRL', true, 8,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_26500', '26.500 Royal Coin', 26500, 1500, 25000, 'BRL', true, 9,  '{}', CURRENT_TIMESTAMP),
  (gen_random_uuid(), 'royal_coin_32000', '32.000 Royal Coin', 32000, 2000, 30000, 'BRL', true, 10, '{}', CURRENT_TIMESTAMP)
ON CONFLICT (code) DO UPDATE SET
  name = EXCLUDED.name,
  up_amount = EXCLUDED.up_amount,
  bonus_amount = EXCLUDED.bonus_amount,
  price_cents = EXCLUDED.price_cents,
  currency = EXCLUDED.currency,
  is_active = true,
  display_order = EXCLUDED.display_order,
  updated_at = CURRENT_TIMESTAMP;

UPDATE store_packages SET is_active = false, updated_at = CURRENT_TIMESTAMP
WHERE code IN ('royal_coin_31500', 'royal_coin_37000', 'royal_coin_44000') AND is_active;

COMMIT;
