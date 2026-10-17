// Configuracao da temporada atual da Escala e da Loja de Royal Coin.
// Fonte unica no codigo para: fallback de criacao dos ranks (reward-cycle.service),
// script de previa somente-leitura (scripts/preview-season-config.ts) e testes que
// conferem o banco migrado. Quem aplica os dados e a migration
// 20261019000000_season_reward_scale_and_store_packages; mantenha os dois iguais.

export const SEASON_REWARD_RANKS = [
  { rankKey: "rank_1", rankNumber: 1, label: "Rank 1", requiredPoints: 3000, defaultBoxItemId: 62573 },
  { rankKey: "rank_2", rankNumber: 2, label: "Rank 2", requiredPoints: 6000, defaultBoxItemId: 62574 },
  { rankKey: "rank_3", rankNumber: 3, label: "Rank 3", requiredPoints: 9000, defaultBoxItemId: 62575 },
  { rankKey: "rank_4", rankNumber: 4, label: "Rank 4", requiredPoints: 13000, defaultBoxItemId: 62576 },
  { rankKey: "rank_5", rankNumber: 5, label: "Rank 5", requiredPoints: 17000, defaultBoxItemId: 62577 },
  { rankKey: "rank_6", rankNumber: 6, label: "Rank 6", requiredPoints: 23000, defaultBoxItemId: 62578 },
  { rankKey: "rank_7", rankNumber: 7, label: "Rank 7", requiredPoints: 30000, defaultBoxItemId: 62579 }
] as const;

// Conteudo exibido de cada caixa: [itemId, quantidade], na ordem de exibicao.
export const SEASON_REWARD_CONTENTS: Record<string, ReadonlyArray<readonly [number, number]>> = {
  rank_1: [[62559, 1], [40189, 3], [41539, 5], [41540, 5], [40184, 5], [40687, 2], [40371, 3]],
  rank_2: [[62730, 6], [40189, 3], [41539, 5], [41540, 5], [40184, 5], [40687, 3], [40371, 2]],
  rank_3: [[40362, 50], [62731, 1], [62732, 6], [62733, 4], [41197, 100], [43852, 100], [41495, 6]],
  rank_4: [[40362, 50], [62565, 1], [62734, 3], [62735, 1], [62582, 1], [62587, 1], [1009, 6], [42170, 150]],
  rank_5: [[40362, 75], [62736, 6], [62737, 6], [62582, 2], [62587, 2], [42170, 200], [62739, 1]],
  rank_6: [[40362, 100], [1958, 5], [60104, 1], [62582, 2], [62587, 2], [42170, 250], [1975, 1], [1976, 1]],
  rank_7: [[62738, 1], [1005, 1], [1971, 1], [62569, 1]]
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
