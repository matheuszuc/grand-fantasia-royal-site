export type BattlePassTrack = 'free' | 'premium'

export type BattlePassRewardState = 'claimed' | 'available' | 'locked' | 'premium-required'

export type BattlePassRewardKind = 'coins' | 'chest' | 'blueCrystal' | 'goldCrystal' | 'purpleCrystal' | 'item'

export type BattlePassReward = {
  level: number
  track: BattlePassTrack
  kind: BattlePassRewardKind
  nameKey: string
  quantity: number
}

export type BattlePassProgress = {
  currentLevel: number
  currentLevelXp: number
  xpPerLevel: number
  dailyXp: number
  dailyXpLimit: number
}
