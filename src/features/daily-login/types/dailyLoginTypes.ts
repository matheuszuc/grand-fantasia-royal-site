export type DailyRewardState = 'claimed' | 'available' | 'locked'

export type DailyReward = {
  claimedAt: string | null
  day: number
  iconUrl: string | null
  itemId: number
  name: string
  quantity: number
  state: DailyRewardState
}
