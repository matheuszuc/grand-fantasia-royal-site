// O Passe de Batalha saiu do site (agora so no jogo). Pedidos antigos do Passe Premium
// continuam na tabela orders com este reward_type, para historico financeiro.
// Um pagamento desse tipo NUNCA deve ser creditado: nao ha mais o que entregar, e o
// caminho generico creditaria AP/Royal Coin por engano. Fica para revisao manual.
export const LEGACY_BATTLE_PASS_PREMIUM_REWARD_TYPE = "BATTLE_PASS_PREMIUM";
