export type DailyRewardState = 'claimed' | 'available' | 'locked'

export type DailyRewardKind = 'coins' | 'chest' | 'blueCrystal' | 'goldCrystal' | 'purpleCrystal' | 'item'

export type DailyReward = {
  day: number
  kind: DailyRewardKind
  nameKey: string
  quantity: number
  state: DailyRewardState
}
