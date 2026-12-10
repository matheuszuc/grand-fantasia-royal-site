// Configuracao da temporada atual da Escala e da Loja de Royal Coin.
// Fonte unica no codigo para: fallback de criacao dos ranks (reward-cycle.service),
// script de previa somente-leitura (scripts/preview-season-config.ts) e testes que
// conferem o banco migrado. Quem aplica os dados e a migration
// 20261210000100_season_reward_scale_december (Escala) e
// 20261019000000_season_reward_scale_and_store_packages (Loja); mantenha os dois iguais.

export const SEASON_REWARD_RANKS = [
  { rankKey: "rank_1", rankNumber: 1, label: "Rank 1", requiredPoints: 3000, defaultBoxItemId: 62762 },
  { rankKey: "rank_2", rankNumber: 2, label: "Rank 2", requiredPoints: 6000, defaultBoxItemId: 62763 },
  { rankKey: "rank_3", rankNumber: 3, label: "Rank 3", requiredPoints: 9000, defaultBoxItemId: 62764 },
  { rankKey: "rank_4", rankNumber: 4, label: "Rank 4", requiredPoints: 13000, defaultBoxItemId: 62765 },
  { rankKey: "rank_5", rankNumber: 5, label: "Rank 5", requiredPoints: 17000, defaultBoxItemId: 62766 },
  { rankKey: "rank_6", rankNumber: 6, label: "Rank 6", requiredPoints: 23000, defaultBoxItemId: 62767 },
  { rankKey: "rank_7", rankNumber: 7, label: "Rank 7", requiredPoints: 30000, defaultBoxItemId: 62768 }
] as const;

// Conteudo exibido de cada caixa: [itemId, quantidade, nome livre?], na ordem de exibicao.
// itemId 0 + nome = item que ainda nao existe no jogo (so exibicao).
export const SEASON_REWARD_CONTENTS: Record<string, ReadonlyArray<readonly [number, number, string?]>> = {
  rank_1: [[40362, 20], [42170, 100], [62559, 1], [41539, 7], [41540, 7], [40189, 5], [40184, 10], [41301, 3]],
  rank_2: [[40362, 30], [42170, 120], [41539, 10], [41540, 10], [62730, 10], [40371, 5], [41197, 75], [43853, 75], [41301, 5]],
  rank_3: [[40362, 45], [42170, 180], [41541, 7], [41495, 6], [62732, 6], [62733, 5], [52550, 1], [41305, 100], [43854, 100]],
  rank_4: [[40362, 65], [42170, 250], [52551, 1], [62734, 4], [62583, 2], [62588, 2], [1009, 5], [53284, 1], [41305, 100], [43854, 100]],
  rank_5: [[40362, 85], [42170, 350], [0, 3, "Bilhete da Raid Nova (abrir ticket)"], [52553, 10], [52554, 10], [62583, 2], [62588, 2], [52555, 1], [52552, 1], [53285, 1]],
  rank_6: [[40362, 110], [42170, 450], [0, 5, "Bilhete da Outra Raid (abrir ticket)"], [60104, 1], [62583, 2], [62588, 2], [52556, 8], [52563, 1], [52553, 10], [52554, 10], [63169, 1]],
  rank_7: [[40362, 145], [42170, 600], [52557, 1], [1005, 1], [1457, 1], [1458, 1], [63726, 1], [62569, 1], [63170, 1]]
};

// upAmount = total creditado (base + bonus).
export const SEASON_STORE_PACKAGES = [
  { code: "royal_coin_100", upAmount: 100, bonusAmount: 0, priceCents: 100 },
  { code: "royal_coin_1000", upAmount: 1000, bonusAmount: 0, priceCents: 1000 },
  { code: "royal_coin_1600", upAmount: 1600, bonusAmount: 100, priceCents: 1500 },
  { code: "royal_coin_2700", upAmount: 2700, bonusAmount: 200, priceCents: 2500 },
  { code: "royal_coin_5300", upAmount: 5300, bonusAmount: 300, priceCents: 5000 },
  { code: "royal_coin_10500", upAmount: 10500, bonusAmount: 500, priceCents: 10000 },
  { code: "royal_coin_15750", upAmount: 15750, bonusAmount: 750, priceCents: 15000 },
  { code: "royal_coin_21000", upAmount: 21000, bonusAmount: 1000, priceCents: 20000 },
  { code: "royal_coin_26500", upAmount: 26500, bonusAmount: 1500, priceCents: 25000 },
  { code: "royal_coin_32000", upAmount: 32000, bonusAmount: 2000, priceCents: 30000 }
] as const;

export const SEASON_RETIRED_PACKAGE_CODES = ["royal_coin_31500", "royal_coin_37000", "royal_coin_44000"] as const;
