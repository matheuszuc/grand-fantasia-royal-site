-- Configure the definitive scale by code, retaining tier UUIDs and historical claims.
-- Safe to rerun: the seven tiers and A options are upserted, and only the
-- current visual contents of those A options are replaced.
BEGIN;

CREATE TEMP TABLE definitive_scale_ranks (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, required_up_total INTEGER NOT NULL,
  box_item_id INTEGER NOT NULL, display_order INTEGER NOT NULL
) ON COMMIT DROP;
INSERT INTO definitive_scale_ranks VALUES
  ('rank_1', 'Rank 1', 1000, 60117, 1),
  ('rank_2', 'Rank 2', 3000, 60118, 2),
  ('rank_3', 'Rank 3', 7000, 60119, 3),
  ('rank_4', 'Rank 4', 12000, 60120, 4),
  ('rank_5', 'Rank 5', 20000, 60121, 5),
  ('rank_6', 'Rank 6', 30000, 60122, 6),
  ('rank_7', 'Rank 7', 40000, 62572, 7);

INSERT INTO reward_tiers (id, code, name, required_up_total, box_game_item_id, display_order, is_active, updated_at)
SELECT gen_random_uuid(), code, name, required_up_total, box_item_id, display_order, true, CURRENT_TIMESTAMP
FROM definitive_scale_ranks
ON CONFLICT (code) DO UPDATE SET
  required_up_total = EXCLUDED.required_up_total,
  box_game_item_id = EXCLUDED.box_game_item_id,
  display_order = EXCLUDED.display_order,
  is_active = true,
  updated_at = CURRENT_TIMESTAMP;

-- Existing options remain for historical claim references but are not offered.
UPDATE reward_tier_options o SET is_active = false, updated_at = CURRENT_TIMESTAMP
FROM reward_tiers t JOIN definitive_scale_ranks r ON r.code = t.code
WHERE o.reward_tier_id = t.id AND o.option_key <> 'A' AND o.is_active;

INSERT INTO reward_tier_options (id, reward_tier_id, option_key, label, box_item_id, is_active, display_order, updated_at)
SELECT gen_random_uuid(), t.id, 'A', 'Opcao A', r.box_item_id, true, 1, CURRENT_TIMESTAMP
FROM reward_tiers t JOIN definitive_scale_ranks r ON r.code = t.code
ON CONFLICT (reward_tier_id, option_key) DO UPDATE SET
  box_item_id = EXCLUDED.box_item_id,
  is_active = true,
  display_order = 1,
  updated_at = CURRENT_TIMESTAMP;

CREATE TEMP TABLE definitive_scale_contents (
  code TEXT NOT NULL, item_id INTEGER NOT NULL,
  quantity INTEGER NOT NULL, display_order INTEGER NOT NULL
) ON COMMIT DROP;
INSERT INTO definitive_scale_contents VALUES
  ('rank_1', 62559, 1, 1),
  ('rank_1', 40185, 5, 2),
  ('rank_1', 40371, 5, 3),
  ('rank_1', 40189, 5, 4),
  ('rank_1', 62560, 1, 5),
  ('rank_1', 40362, 30, 6),
  ('rank_2', 1009, 2, 1),
  ('rank_2', 62561, 1, 2),
  ('rank_2', 62562, 3, 3),
  ('rank_2', 43968, 1, 4),
  ('rank_2', 41196, 75, 5),
  ('rank_2', 60125, 5, 6),
  ('rank_3', 62563, 1, 1),
  ('rank_3', 62564, 5, 2),
  ('rank_3', 62565, 1, 3),
  ('rank_3', 41539, 10, 4),
  ('rank_3', 41540, 10, 5),
  ('rank_3', 40362, 35, 6),
  ('rank_4', 62566, 6, 1),
  ('rank_4', 62567, 6, 2),
  ('rank_4', 62585, 1, 3),
  ('rank_4', 62580, 4, 4),
  ('rank_4', 1009, 2, 5),
  ('rank_4', 60125, 7, 6),
  ('rank_5', 62568, 1, 1),
  ('rank_5', 60125, 8, 2),
  ('rank_5', 60124, 1, 3),
  ('rank_5', 62586, 4, 4),
  ('rank_5', 1009, 2, 5),
  ('rank_5', 40362, 40, 6),
  ('rank_6', 62569, 1, 1),
  ('rank_6', 62183, 1, 2),
  ('rank_6', 1329, 1, 3),
  ('rank_6', 1330, 1, 4),
  ('rank_6', 60104, 1, 5),
  ('rank_6', 60125, 10, 6),
  ('rank_6', 40362, 45, 7),
  ('rank_7', 62570, 1, 1),
  ('rank_7', 1005, 1, 2),
  ('rank_7', 40362, 50, 3);

DELETE FROM reward_option_contents c USING reward_tier_options o, reward_tiers t, definitive_scale_ranks r
WHERE c.reward_option_id = o.id AND o.reward_tier_id = t.id
  AND t.code = r.code AND o.option_key = 'A';

INSERT INTO reward_option_contents (id, reward_option_id, item_id, quantity, display_order, updated_at)
SELECT gen_random_uuid(), o.id, c.item_id, c.quantity, c.display_order, CURRENT_TIMESTAMP
FROM definitive_scale_contents c
JOIN reward_tiers t ON t.code = c.code
JOIN reward_tier_options o ON o.reward_tier_id = t.id AND o.option_key = 'A';

COMMIT;
