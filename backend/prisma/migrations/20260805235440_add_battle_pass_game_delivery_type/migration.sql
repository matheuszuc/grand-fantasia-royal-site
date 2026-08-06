-- game_deliveries_type_check nunca foi atualizada quando o Passe de Batalha passou a
-- criar GameDelivery com type = 'BATTLE_PASS' (migration 20260716170000_add_battle_pass_runtime),
-- causando violacao de check constraint (23514) em todo resgate real.
ALTER TABLE "game_deliveries" DROP CONSTRAINT "game_deliveries_type_check";

ALTER TABLE "game_deliveries" ADD CONSTRAINT "game_deliveries_type_check"
  CHECK ("type" IN ('CREDIT_AP', 'REWARD_BOX', 'BATTLE_PASS'));
