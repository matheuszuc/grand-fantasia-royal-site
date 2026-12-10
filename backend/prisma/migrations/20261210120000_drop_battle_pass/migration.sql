-- O Passe de Batalha saiu do site: passa a existir somente dentro do jogo.
-- Remove as tabelas do Passe e os baselines usados para calcular XP
-- (missoes e vitorias de arena). IRREVERSIVEL: faca backup antes (ver PR).
--
-- Fica preservado (historico financeiro e de entregas):
--   - pedidos e pagamentos do Passe Premium (orders.reward_type = 'BATTLE_PASS_PREMIUM');
--   - entregas no jogo ja feitas (game_deliveries.type = 'BATTLE_PASS').
-- battle_pass_claims referencia game_deliveries/reward_deliveries (FK do lado do claim),
-- entao apagar os claims nao toca nessas tabelas.
DROP TABLE IF EXISTS "battle_pass_claims";
DROP TABLE IF EXISTS "battle_pass_entitlements";
DROP TABLE IF EXISTS "battle_pass_xp_events";
DROP TABLE IF EXISTS "battle_pass_progress";
DROP TABLE IF EXISTS "battle_pass_rewards";
DROP TABLE IF EXISTS "battle_pass_seasons";
DROP TABLE IF EXISTS "mission_state_baselines";
DROP TABLE IF EXISTS "arena_win_baselines";
