-- Nova escala de recompensas: substitui os itens de conteudo das caixas dos ranks
-- rank_1..rank_6. O reward_tier_id de cada rank e resolvido pelo "code" (sem UUID
-- hardcoded). DELETE dos itens antigos + INSERT dos novos na mesma migration (as
-- migrations do Prisma rodam dentro de uma transacao).
--
-- game_item_id usa placeholder derivado (content_rank_N_M): os itens de conteudo NAO
-- sao entregues individualmente no jogo — a entrega da caixa usa o box_game_item_id
-- do proprio rank (reward_tiers), atualizado separadamente pelo endpoint admin. Estes
-- ids servem apenas como identificador estavel/informativo da linha.

DELETE FROM "reward_tier_items"
WHERE "reward_tier_id" IN (
  SELECT "id" FROM "reward_tiers"
  WHERE "code" IN ('rank_1', 'rank_2', 'rank_3', 'rank_4', 'rank_5', 'rank_6')
);

INSERT INTO "reward_tier_items" (
  "id",
  "reward_tier_id",
  "item_name",
  "item_description",
  "game_item_id",
  "quantity",
  "display_order",
  "updated_at"
)
SELECT
  gen_random_uuid(),
  rt."id",
  data."item_name",
  data."item_description",
  data."game_item_id",
  data."quantity",
  data."display_order",
  CURRENT_TIMESTAMP
FROM "reward_tiers" rt
JOIN (
  VALUES
    -- RANK 1
    ('rank_1', 'Barros', NULL::text, 'content_rank_1_1', 20, 1),
    ('rank_1', 'Enchant Lendário lvl 70', NULL, 'content_rank_1_2', 10, 2),
    ('rank_1', 'Enchant Roxo lvl 70', NULL, 'content_rank_1_3', 5, 3),
    ('rank_1', 'Formão', NULL, 'content_rank_1_4', 1, 4),
    ('rank_1', 'Inscrição lvl 1 +7', NULL, 'content_rank_1_5', 2, 5),
    ('rank_1', 'Inscrição lvl 3 +10', NULL, 'content_rank_1_6', 2, 6),
    ('rank_1', 'Trevo de Alquimia 100%', NULL, 'content_rank_1_7', 2, 7),
    ('rank_1', 'Caixa de Amuleto XP (25%/50%/75%/100%)', NULL, 'content_rank_1_8', 1, 8),
    ('rank_1', 'Talento Coin', NULL, 'content_rank_1_9', 1, 9),
    ('rank_1', 'Pedra da Amizade +25% Mov. Speed', '1 dia', 'content_rank_1_10', 1, 10),
    -- RANK 2
    ('rank_2', 'Barros', NULL, 'content_rank_2_1', 30, 1),
    ('rank_2', 'Enchant Lendário lvl 70', NULL, 'content_rank_2_2', 20, 2),
    ('rank_2', 'Enchant Roxo lvl 70', NULL, 'content_rank_2_3', 10, 3),
    ('rank_2', 'Formão', NULL, 'content_rank_2_4', 2, 4),
    ('rank_2', 'Inscrição lvl 1 +7', NULL, 'content_rank_2_5', 3, 5),
    ('rank_2', 'Inscrição lvl 3 +10', NULL, 'content_rank_2_6', 3, 6),
    ('rank_2', 'Trevo de Alquimia 100%', NULL, 'content_rank_2_7', 3, 7),
    ('rank_2', 'Mochila 30 slots', NULL, 'content_rank_2_8', 1, 8),
    ('rank_2', 'Cartão VIP Sprite da Glória LVL 1', NULL, 'content_rank_2_9', 1, 9),
    ('rank_2', 'Pedra da Amizade +25% Mov. Speed', '1 dia', 'content_rank_2_10', 1, 10),
    -- RANK 3
    ('rank_3', 'Barros', NULL, 'content_rank_3_1', 50, 1),
    ('rank_3', 'Enchant Lendário lvl 70', NULL, 'content_rank_3_2', 30, 2),
    ('rank_3', 'Enchant Roxo lvl 70', NULL, 'content_rank_3_3', 15, 3),
    ('rank_3', 'Inscrição lvl 1 +7', NULL, 'content_rank_3_4', 3, 4),
    ('rank_3', 'Inscrição lvl 3 +10', NULL, 'content_rank_3_5', 3, 5),
    ('rank_3', 'Pedra da Amizade +25% Mov. Speed', '1 dia', 'content_rank_3_6', 1, 6),
    ('rank_3', 'Mochila Sprite 20 slots', NULL, 'content_rank_3_7', 1, 7),
    ('rank_3', 'Caixa de Pedras', NULL, 'content_rank_3_8', 2, 8),
    ('rank_3', 'Talento Coin', NULL, 'content_rank_3_9', 2, 9),
    ('rank_3', 'Peças de Alquimia', NULL, 'content_rank_3_10', 100, 10),
    -- RANK 4
    ('rank_4', 'Barros', NULL, 'content_rank_4_1', 60, 1),
    ('rank_4', 'Enchant Lendário lvl 70', NULL, 'content_rank_4_2', 40, 2),
    ('rank_4', 'Enchant Roxo lvl 70', NULL, 'content_rank_4_3', 20, 3),
    ('rank_4', 'Formão', NULL, 'content_rank_4_4', 3, 4),
    ('rank_4', 'Mochila 30 slots', NULL, 'content_rank_4_5', 1, 5),
    ('rank_4', 'Mochila Sprite 20 slots', NULL, 'content_rank_4_6', 1, 6),
    ('rank_4', 'Caixa de Fantasias Exclusiva — escolha 4 skins', NULL, 'content_rank_4_7', 1, 7),
    ('rank_4', 'Caixa de Pedras', NULL, 'content_rank_4_8', 3, 8),
    ('rank_4', 'Talento Coin', NULL, 'content_rank_4_9', 2, 9),
    ('rank_4', 'Peças de Alquimia', NULL, 'content_rank_4_10', 150, 10),
    -- RANK 5
    ('rank_5', 'Barros', NULL, 'content_rank_5_1', 70, 1),
    ('rank_5', 'Máscara de Combate PVE "Doce"', '25 dias', 'content_rank_5_2', 1, 2),
    ('rank_5', 'Caixa de Montaria Exclusiva — Escolhe x1', NULL, 'content_rank_5_3', 1, 3),
    ('rank_5', 'Formão', NULL, 'content_rank_5_4', 4, 4),
    ('rank_5', 'Inscrição lvl 1 +7', NULL, 'content_rank_5_5', 4, 5),
    ('rank_5', 'Inscrição lvl 3 +10', NULL, 'content_rank_5_6', 4, 6),
    ('rank_5', 'Trevo de Alquimia 100%', NULL, 'content_rank_5_7', 2, 7),
    ('rank_5', 'Caixa de Pedras', NULL, 'content_rank_5_8', 2, 8),
    ('rank_5', 'Caixa de Núcleo Mov-speed — Escolhe x1', NULL, 'content_rank_5_9', 1, 9),
    ('rank_5', 'Peças de Alquimia', NULL, 'content_rank_5_10', 200, 10),
    -- RANK 6
    ('rank_6', 'Barros Alquimia', NULL, 'content_rank_6_1', 80, 1),
    ('rank_6', 'Surpresa GM Exclusiva', NULL, 'content_rank_6_2', 1, 2),
    ('rank_6', 'Caixa de Títulos', NULL, 'content_rank_6_3', 1, 3),
    ('rank_6', 'Montaria de DG 125%', NULL, 'content_rank_6_4', 1, 4),
    ('rank_6', 'Cartão VIP Alquimia Nobre LVL 2', NULL, 'content_rank_6_5', 1, 5),
    ('rank_6', 'Título da Escala', NULL, 'content_rank_6_6', 1, 6),
    ('rank_6', 'Mochila 30 slots', NULL, 'content_rank_6_7', 3, 7),
    ('rank_6', 'Mochila Sprite 20 slots', NULL, 'content_rank_6_8', 3, 8),
    ('rank_6', 'Peças de Alquimia', NULL, 'content_rank_6_9', 250, 9)
) AS data("code", "item_name", "item_description", "game_item_id", "quantity", "display_order")
  ON rt."code" = data."code";
