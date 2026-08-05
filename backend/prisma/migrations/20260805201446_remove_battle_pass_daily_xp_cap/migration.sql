-- Remove o teto diario de XP do Passe de Batalha (nunca foi decisao de design
-- pretendida; o unico limitador de progresso deve ser o teto total da temporada).
-- Nao afeta o limite MENSAL de vitorias de Arena (arena_win_baselines) nem o
-- sistema de Login Diario (tabela separada, regras proprias).
ALTER TABLE "battle_pass_progress" DROP COLUMN "daily_xp";
ALTER TABLE "battle_pass_progress" DROP COLUMN "daily_xp_date";
