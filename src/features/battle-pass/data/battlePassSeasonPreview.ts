import { royalAssets } from '../../../assets/royalAssets'
import type { BattlePassReward, BattlePassRewardIcon, BattlePassTrack } from '../types/battlePassTypes'

type BattlePassPreviewRewardInput = {
  level: number
  track: BattlePassTrack
  itemName: string
  quantity: number
  icon: BattlePassRewardIcon
}

const genericIconUrls: Record<BattlePassRewardIcon, string> = {
  exp: royalAssets.crystals.blue,
  book: royalAssets.rewards.item,
  hammer: royalAssets.rewards.item,
  crystal: royalAssets.crystals.purple,
  chest: royalAssets.rewards.chest,
  costume: royalAssets.rewards.item,
  mount: royalAssets.crystals.gold,
  coin: royalAssets.rewards.coins,
  vip: royalAssets.rewards.chest,
}

const freeRewards: BattlePassPreviewRewardInput[] = [
  { level: 1, track: 'free', itemName: 'Amuleto EXP 25%', quantity: 3, icon: 'exp' },
  { level: 2, track: 'free', itemName: 'Inscricao Level 1', quantity: 2, icon: 'book' },
  { level: 3, track: 'free', itemName: 'Barro', quantity: 5, icon: 'hammer' },
  { level: 4, track: 'free', itemName: 'Amuleto EXP 25%', quantity: 3, icon: 'exp' },
  { level: 5, track: 'free', itemName: 'Encantamento Lendario', quantity: 4, icon: 'crystal' },
  { level: 6, track: 'free', itemName: 'Inscricao Level 1', quantity: 2, icon: 'book' },
  { level: 7, track: 'free', itemName: 'Amuleto EXP 50%', quantity: 2, icon: 'exp' },
  { level: 8, track: 'free', itemName: 'Barro', quantity: 5, icon: 'hammer' },
  { level: 9, track: 'free', itemName: 'Fantasia - Cabeca', quantity: 1, icon: 'costume' },
  { level: 10, track: 'free', itemName: 'Project Coin', quantity: 1, icon: 'coin' },
  { level: 11, track: 'free', itemName: 'Inscricao Level 1', quantity: 2, icon: 'book' },
  { level: 12, track: 'free', itemName: 'Amuleto EXP 75%', quantity: 4, icon: 'exp' },
  { level: 13, track: 'free', itemName: 'Encantamento Lendario', quantity: 3, icon: 'crystal' },
  { level: 14, track: 'free', itemName: 'Barro', quantity: 5, icon: 'hammer' },
  { level: 15, track: 'free', itemName: 'Fantasia - Corpo', quantity: 1, icon: 'costume' },
  { level: 16, track: 'free', itemName: 'Peca de Alquimia', quantity: 25, icon: 'hammer' },
  { level: 17, track: 'free', itemName: 'Amuleto EXP 50%', quantity: 2, icon: 'exp' },
  { level: 18, track: 'free', itemName: 'Inscricao Level 1', quantity: 2, icon: 'book' },
  { level: 19, track: 'free', itemName: 'Encantamento Lendario', quantity: 3, icon: 'crystal' },
  { level: 20, track: 'free', itemName: 'Fantasia - Asa', quantity: 1, icon: 'costume' },
  { level: 21, track: 'free', itemName: 'Amuleto EXP 100%', quantity: 2, icon: 'exp' },
  { level: 22, track: 'free', itemName: 'Barro', quantity: 10, icon: 'hammer' },
  { level: 23, track: 'free', itemName: 'Inscricao Level 1', quantity: 4, icon: 'book' },
  { level: 24, track: 'free', itemName: 'Fantasia - Arma', quantity: 1, icon: 'costume' },
  { level: 25, track: 'free', itemName: 'Peca de Alquimia', quantity: 50, icon: 'hammer' },
]

const premiumRewards: BattlePassPreviewRewardInput[] = [
  { level: 1, track: 'premium', itemName: 'Amuleto EXP 50%', quantity: 3, icon: 'exp' },
  { level: 2, track: 'premium', itemName: 'Encantamento Lendario', quantity: 4, icon: 'crystal' },
  { level: 3, track: 'premium', itemName: 'Barro', quantity: 10, icon: 'hammer' },
  { level: 4, track: 'premium', itemName: 'Amuleto EXP 75%', quantity: 3, icon: 'exp' },
  { level: 5, track: 'premium', itemName: 'Fantasia - Cabeca', quantity: 1, icon: 'costume' },
  { level: 6, track: 'premium', itemName: 'Encantamento Lendario', quantity: 4, icon: 'crystal' },
  { level: 7, track: 'premium', itemName: 'Amuleto EXP 25%', quantity: 4, icon: 'exp' },
  { level: 8, track: 'premium', itemName: 'Barro', quantity: 10, icon: 'hammer' },
  { level: 9, track: 'premium', itemName: 'Fantasia - Corpo', quantity: 1, icon: 'costume' },
  { level: 10, track: 'premium', itemName: 'Project Coin', quantity: 1, icon: 'coin' },
  { level: 11, track: 'premium', itemName: 'Peca de Alquimia', quantity: 75, icon: 'hammer' },
  { level: 12, track: 'premium', itemName: 'Amuleto EXP 100%', quantity: 8, icon: 'exp' },
  { level: 13, track: 'premium', itemName: 'Encantamento Lendario', quantity: 8, icon: 'crystal' },
  { level: 14, track: 'premium', itemName: 'Barro', quantity: 10, icon: 'hammer' },
  { level: 15, track: 'premium', itemName: 'Fantasia - Asa', quantity: 1, icon: 'costume' },
  { level: 16, track: 'premium', itemName: 'Peca de Alquimia', quantity: 100, icon: 'hammer' },
  { level: 17, track: 'premium', itemName: 'Amuleto EXP 50%', quantity: 3, icon: 'exp' },
  { level: 18, track: 'premium', itemName: 'Inscricao Level 1', quantity: 8, icon: 'book' },
  { level: 19, track: 'premium', itemName: 'Encantamento Lendario', quantity: 4, icon: 'crystal' },
  { level: 20, track: 'premium', itemName: 'Fantasia - Arma', quantity: 1, icon: 'costume' },
  { level: 21, track: 'premium', itemName: 'Amuleto EXP 75%', quantity: 3, icon: 'exp' },
  { level: 22, track: 'premium', itemName: 'Barro', quantity: 20, icon: 'hammer' },
  { level: 23, track: 'premium', itemName: 'Montaria de Combate', quantity: 1, icon: 'mount' },
  { level: 24, track: 'premium', itemName: 'Moeda da Corte', quantity: 1, icon: 'coin' },
  { level: 25, track: 'premium', itemName: 'VIP', quantity: 1, icon: 'vip' },
]

function toPreviewReward(reward: BattlePassPreviewRewardInput): BattlePassReward {
  return {
    level: reward.level,
    track: reward.track,
    rewardType: 'ITEM',
    itemId: null,
    name: reward.itemName,
    icon: reward.icon,
    iconUrl: genericIconUrls[reward.icon],
    quantity: reward.quantity,
    state: reward.track === 'premium' ? 'premium-required' : 'available',
    claimBlockedReason: 'discord-required',
    claimedAt: null,
  }
}

export const battlePassSeasonPreviewRewards = {
  free: freeRewards.map(toPreviewReward),
  premium: premiumRewards.map(toPreviewReward),
} as const

export function createBattlePassPreviewRewards() {
  return {
    free: battlePassSeasonPreviewRewards.free.map((reward) => ({ ...reward })),
    premium: battlePassSeasonPreviewRewards.premium.map((reward) => ({ ...reward })),
  }
}
