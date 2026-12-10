export type RewardTierStatus = 'locked' | 'eligible' | 'claimed' | 'delivery_pending' | 'delivered'

export type RewardItem = {
  itemId?: number
  name: string
  quantity: number
  description?: string
  imageUrl?: string
  wikiUrl?: string | null
  existsInWiki?: boolean
  // Item que ainda nao existe no jogo: so o nome, sem link nem aviso de ausente.
  isPlaceholder?: boolean
}

export type RewardOption = {
  id: string | null
  optionKey: string
  label: string
  boxItemId: number
  boxName: string
  boxIconUrl?: string | null
  wikiUrl?: string | null
  existsInWiki?: boolean
  contents: RewardItem[]
}

export type RewardTier = {
  code: string
  name: string
  boxName: string
  requiredUpTotal: number
  status: RewardTierStatus
  description: string
  items: RewardItem[]
  options: RewardOption[]
  claimedAt?: string | null
  selectedOptionKey?: string | null
  selectedRewardOptionId?: string | null
  selectedBoxItemId?: number | null
}

export function getRewardTierRankNumber(tier: { code: string; name?: string }) {
  return tier.code.match(/rank[_-]?(\d+)/i)?.[1] ?? tier.name?.match(/\d+/)?.[0] ?? '1'
}

export function getRewardTierPublicTitle(tier: { code: string; name?: string }) {
  return `Rank ${getRewardTierRankNumber(tier)}`
}

export function getRewardTierRequiredAp(tier: { code: string; requiredUpTotal: number }) {
  return tier.requiredUpTotal
}
