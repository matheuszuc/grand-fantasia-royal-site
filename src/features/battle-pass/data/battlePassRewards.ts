import type { BattlePassProgress, BattlePassReward, BattlePassRewardKind, BattlePassTrack } from '../types/battlePassTypes'

export const mockBattlePassProgress: BattlePassProgress = {
  currentLevel: 8,
  currentLevelXp: 42,
  xpPerLevel: 100,
  dailyXp: 68,
  dailyXpLimit: 100,
}

export const mockBattlePassPremiumPrice = 'R$ 49,90'

const freeCycle: Array<{ kind: BattlePassRewardKind; nameKey: string; quantity: number }> = [
  { kind: 'coins', nameKey: 'royalCoins', quantity: 120 },
  { kind: 'item', nameKey: 'upgradeStone', quantity: 2 },
  { kind: 'blueCrystal', nameKey: 'blueCrystal', quantity: 1 },
  { kind: 'chest', nameKey: 'supplyChest', quantity: 1 },
  { kind: 'coins', nameKey: 'royalCoins', quantity: 180 },
]

const premiumCycle: Array<{ kind: BattlePassRewardKind; nameKey: string; quantity: number }> = [
  { kind: 'goldCrystal', nameKey: 'goldCrystal', quantity: 1 },
  { kind: 'purpleCrystal', nameKey: 'arcaneCrystal', quantity: 1 },
  { kind: 'chest', nameKey: 'royalChest', quantity: 1 },
  { kind: 'coins', nameKey: 'royalCoins', quantity: 420 },
  { kind: 'item', nameKey: 'premiumRelic', quantity: 1 },
]

function createTrackRewards(track: BattlePassTrack): BattlePassReward[] {
  const cycle = track === 'free' ? freeCycle : premiumCycle

  return Array.from({ length: 25 }, (_, index) => {
    const level = index + 1
    const reward = cycle[index % cycle.length]

    return {
      level,
      track,
      kind: reward.kind,
      nameKey: reward.nameKey,
      quantity: reward.quantity + (level % 5 === 0 ? 100 : 0),
    }
  })
}

export function createBattlePassRewards() {
  return {
    free: createTrackRewards('free'),
    premium: createTrackRewards('premium'),
  }
}
