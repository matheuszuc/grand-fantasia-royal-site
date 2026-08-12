-- Atualiza os pontos necessarios (required_up_total) dos ranks existentes da
-- Escala de Recompensas e cria o Rank 7. O Rank 7 e criado sem
-- box_game_item_id (a caixa ainda nao foi definida) e sem opcao/itens
-- configurados - isso sera feito depois via Life Admin Tool Royal.
--
-- O Rank 7 fica automaticamente oculto da API publica (getPublicTiers /
-- getCurrentScaleProgress) enquanto REWARD_SCALE_VISIBLE_TIERS_LIMIT continuar
-- em 3, pois essas rotas usam `take: env.REWARD_SCALE_VISIBLE_TIERS_LIMIT`
-- ordenado por display_order (ver reward-cycle.service.ts).

UPDATE "reward_tiers" SET "required_up_total" = data."required_up_total", "updated_at" = CURRENT_TIMESTAMP
FROM (VALUES
  ('rank_1', 3000),
  ('rank_2', 7000),
  ('rank_3', 12000),
  ('rank_4', 18000),
  ('rank_5', 24000),
  ('rank_6', 30000)
) AS data(code, required_up_total)
WHERE "reward_tiers"."code" = data.code;

INSERT INTO "reward_tiers" ("id", "code", "name", "required_up_total", "box_game_item_id", "display_order", "is_active", "updated_at")
VALUES (gen_random_uuid(), 'rank_7', 'Rank 7', 40000, NULL, 7, true, CURRENT_TIMESTAMP);
