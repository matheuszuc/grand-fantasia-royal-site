-- Temporada de dezembro/2026 da Escala: caixas novas (62762-62768) e conteudo exibido.
-- Limites de pontos mantidos. Somente dados; idempotente (pode rodar de novo).
-- Mesmo procedimento da 20261019000000: atualiza os 7 ranks por code, mantendo UUIDs e
-- claims historicos. A entrega continua sendo SOMENTE a caixa da opcao A x1;
-- reward_option_contents e apenas exibicao. Os bilhetes de Raid ainda nao existem no
-- jogo: entram com item_id 0 e nome livre (label) ate o ID ser criado.
-- A Loja de Royal Coin nao muda. Depois do deploy: reset da Escala pela Life Admin Tool.
BEGIN;

CREATE TEMP TABLE season_scale_ranks (
  code TEXT PRIMARY KEY, name TEXT NOT NULL, required_up_total INTEGER NOT NULL,
  box_item_id INTEGER NOT NULL, display_order INTEGER NOT NULL
) ON COMMIT DROP;
INSERT INTO season_scale_ranks VALUES
  ('rank_1', 'Rank 1', 3000, 62762, 1),
  ('rank_2', 'Rank 2', 6000, 62763, 2),
  ('rank_3', 'Rank 3', 9000, 62764, 3),
  ('rank_4', 'Rank 4', 13000, 62765, 4),
  ('rank_5', 'Rank 5', 17000, 62766, 5),
  ('rank_6', 'Rank 6', 23000, 62767, 6),
  ('rank_7', 'Rank 7', 30000, 62768, 7);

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
  quantity INTEGER NOT NULL, display_order INTEGER NOT NULL, label TEXT
) ON COMMIT DROP;
INSERT INTO season_scale_contents VALUES
  ('rank_1', 40362, 20, 1, NULL), ('rank_1', 42170, 100, 2, NULL), ('rank_1', 62559, 1, 3, NULL), ('rank_1', 41539, 7, 4, NULL), ('rank_1', 41540, 7, 5, NULL), ('rank_1', 40189, 5, 6, NULL), ('rank_1', 40184, 10, 7, NULL), ('rank_1', 41301, 3, 8, NULL),
  ('rank_2', 40362, 30, 1, NULL), ('rank_2', 42170, 120, 2, NULL), ('rank_2', 41539, 10, 3, NULL), ('rank_2', 41540, 10, 4, NULL), ('rank_2', 62730, 10, 5, NULL), ('rank_2', 40371, 5, 6, NULL), ('rank_2', 41197, 75, 7, NULL), ('rank_2', 43853, 75, 8, NULL), ('rank_2', 41301, 5, 9, NULL),
  ('rank_3', 40362, 45, 1, NULL), ('rank_3', 42170, 180, 2, NULL), ('rank_3', 41541, 7, 3, NULL), ('rank_3', 41495, 6, 4, NULL), ('rank_3', 62732, 6, 5, NULL), ('rank_3', 62733, 5, 6, NULL), ('rank_3', 52550, 1, 7, NULL), ('rank_3', 41305, 100, 8, NULL), ('rank_3', 43854, 100, 9, NULL),
  ('rank_4', 40362, 65, 1, NULL), ('rank_4', 42170, 250, 2, NULL), ('rank_4', 52551, 1, 3, NULL), ('rank_4', 62734, 4, 4, NULL), ('rank_4', 62583, 2, 5, NULL), ('rank_4', 62588, 2, 6, NULL), ('rank_4', 1009, 5, 7, NULL), ('rank_4', 53284, 1, 8, NULL), ('rank_4', 41305, 100, 9, NULL), ('rank_4', 43854, 100, 10, NULL),
  ('rank_5', 40362, 85, 1, NULL), ('rank_5', 42170, 350, 2, NULL), ('rank_5', 0, 3, 3, 'Bilhete da Raid Nova (abrir ticket)'), ('rank_5', 52553, 10, 4, NULL), ('rank_5', 52554, 10, 5, NULL), ('rank_5', 62583, 2, 6, NULL), ('rank_5', 62588, 2, 7, NULL), ('rank_5', 52555, 1, 8, NULL), ('rank_5', 52552, 1, 9, NULL), ('rank_5', 53285, 1, 10, NULL),
  ('rank_6', 40362, 110, 1, NULL), ('rank_6', 42170, 450, 2, NULL), ('rank_6', 0, 5, 3, 'Bilhete da Outra Raid (abrir ticket)'), ('rank_6', 60104, 1, 4, NULL), ('rank_6', 62583, 2, 5, NULL), ('rank_6', 62588, 2, 6, NULL), ('rank_6', 52556, 8, 7, NULL), ('rank_6', 52563, 1, 8, NULL), ('rank_6', 52553, 10, 9, NULL), ('rank_6', 52554, 10, 10, NULL), ('rank_6', 63169, 1, 11, NULL),
  ('rank_7', 40362, 145, 1, NULL), ('rank_7', 42170, 600, 2, NULL), ('rank_7', 52557, 1, 3, NULL), ('rank_7', 1005, 1, 4, NULL), ('rank_7', 1457, 1, 5, NULL), ('rank_7', 1458, 1, 6, NULL), ('rank_7', 63726, 1, 7, NULL), ('rank_7', 62569, 1, 8, NULL), ('rank_7', 63170, 1, 9, NULL);

DELETE FROM reward_option_contents c USING reward_tier_options o, reward_tiers t, season_scale_ranks r
WHERE c.reward_option_id = o.id AND o.reward_tier_id = t.id
  AND t.code = r.code AND o.option_key = 'A';

INSERT INTO reward_option_contents (id, reward_option_id, item_id, quantity, label, display_order, updated_at)
SELECT gen_random_uuid(), o.id, c.item_id, c.quantity, c.label, c.display_order, CURRENT_TIMESTAMP
FROM season_scale_contents c
JOIN reward_tiers t ON t.code = c.code
JOIN reward_tier_options o ON o.reward_tier_id = t.id AND o.option_key = 'A';

COMMIT;
