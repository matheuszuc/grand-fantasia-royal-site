import type { DailyReward, DailyRewardKind, DailyRewardState } from '../types/dailyLoginTypes'

const rewardCycle: Array<{ kind: DailyRewardKind; nameKey: string; quantity: number }> = [
  { kind: 'coins', nameKey: 'royalCoins', quantity: 120 },
  { kind: 'blueCrystal', nameKey: 'blueCrystal', quantity: 1 },
  { kind: 'item', nameKey: 'upgradeStone', quantity: 3 },
  { kind: 'chest', nameKey: 'supplyChest', quantity: 1 },
  { kind: 'goldCrystal', nameKey: 'goldCrystal', quantity: 1 },
  { kind: 'coins', nameKey: 'royalCoins', quantity: 220 },
  { kind: 'purpleCrystal', nameKey: 'arcaneCrystal', quantity: 1 },
]

function getInitialState(day: number): DailyRewardState {
  if (day <= 6) return 'claimed'
  if (day === 7) return 'available'
  return 'locked'
}

export function createDailyLoginRewards(): DailyReward[] {
  return Array.from({ length: 30 }, (_, index) => {
    const day = index + 1
    const reward = rewardCycle[index % rewardCycle.length]

    return {
      day,
      kind: reward.kind,
      nameKey: reward.nameKey,
      quantity: reward.quantity + (day % 5 === 0 ? 80 : 0),
      state: getInitialState(day),
    }
  })
}
