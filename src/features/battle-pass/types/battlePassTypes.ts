export type BattlePassTrack = 'free' | 'premium'

export type BattlePassRewardType = 'ITEM'

export type BattlePassRewardIcon =
  | 'exp'
  | 'book'
  | 'hammer'
  | 'crystal'
  | 'chest'
  | 'costume'
  | 'mount'
  | 'coin'
  | 'vip'

export type BattlePassRewardState =
  | 'claimed'
  | 'available'
  | 'locked'
  | 'premium-required'

export type BattlePassClaimBlockedReason =
  | 'none'
  | 'discord-required'
  | 'not-started'
  | 'premium-required'
  | 'level-locked'
  | 'already-claimed'
  | 'game-account-required'

export type BattlePassReward = {
  level: number
  track: BattlePassTrack
  rewardType: BattlePassRewardType
  itemId: number | null
  name: string
  icon: BattlePassRewardIcon
  iconUrl: string | null
  quantity: number
  state: BattlePassRewardState
  claimBlockedReason: BattlePassClaimBlockedReason
  claimedAt: string | null
}

export type BattlePassProgress = {
  currentXp: number
  currentLevel: number
  currentLevelXp: number
  xpPerLevel: number
  xpToNextLevel: number
  maxLevel: number
  startedAt: string | null
}

export type BattlePassStatus = {
  available: boolean
  season: {
    id: string
    year: number
    month: number
    startsAt: string
    endsAt: string
  }
  started: boolean
  requirements: {
    discordLinked: boolean
    gameAccountLinked: boolean
    battlePassStarted: boolean
  }
  progress: BattlePassProgress
  premiumActive: boolean
  premiumPurchaseEnabled: boolean
  // Preco definido pelo backend (fonte unica); a cobranca sempre usa o valor do servidor.
  premiumPrice?: { amountCents: number; currency: string }
  catalog: {
    complete: boolean
    expectedFree: number
    expectedPremium: number
    freeCount: number
    premiumCount: number
    missingFreeLevels: number[]
    missingPremiumLevels: number[]
  }
  rewardsFree: BattlePassReward[]
  rewardsPremium: BattlePassReward[]
}
