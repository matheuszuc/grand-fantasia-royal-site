import { apiRequest } from '../../../services/api'
import {
  getRewardTierPublicTitle,
  getRewardTierRankNumber,
  getRewardTierRequiredAp,
  type RewardItem,
  type RewardTier,
  type RewardTierStatus,
} from '../../../data/rewardTiers'

type BackendRewardItem = {
  itemName: string
  itemDescription: string | null
  gameItemId: string
  quantity: number
  displayOrder: number
}

type BackendRewardTier = {
  code: string
  name: string
  requiredUpTotal: number
  displayOrder: number
  status: RewardTierStatus
  items: BackendRewardItem[]
}

type BackendRewardScaleResponse = {
  currentCycle: {
    cycleNumber: number
    accumulatedUp: number
    status: string
  }
  nextTier: {
    code: string
    name: string
    requiredUpTotal: number
    missingUp: number
  } | null
  tiers: BackendRewardTier[]
}

type BackendPublicRewardTiersResponse = {
  tiers: Array<Omit<BackendRewardTier, 'status'>>
}

export type RewardScale = {
  currentCycle: {
    cycleNumber: number
    accumulatedAp: number
    status: string
  }
  nextRank: {
    code: string
    name: string
    requiredAp: number
    missingAp: number
  } | null
  tiers: RewardTier[]
}

function getRankNumber(tier: BackendRewardTier) {
  return getRewardTierRankNumber(tier)
}

function getBoxName(tier: BackendRewardTier) {
  return `Escala Rank ${getRankNumber(tier)}`
}

function normalizePublicName(name: string) {
  return name
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .trim()
    .toLowerCase()
}

function isDeliveredBoxItem(item: BackendRewardItem, boxName: string) {
  const itemName = normalizePublicName(item.itemName)
  const deliveredBoxName = normalizePublicName(boxName)

  return itemName === deliveredBoxName || /^caixa\s+rank\s+\d+/.test(itemName)
}

function normalizeRewardItems(tier: BackendRewardTier, boxName: string): RewardItem[] {
  // Itens vem do banco (reward_tier_items) via API. Filtra a linha da propria caixa
  // entregue (ex.: "Caixa Rank N"), deixando apenas o conteudo publico do rank.
  const visualItems = tier.items
    .filter((item) => !isDeliveredBoxItem(item, boxName))
    .map((item) => ({
      name: item.itemName,
      quantity: item.quantity,
      description: item.itemDescription ?? undefined,
    }))

  return visualItems.length > 0
    ? visualItems
    : [
        {
          name: `Caixa do ${getRewardTierPublicTitle(tier)}`,
          quantity: 1,
          description: 'Conteúdo público da caixa deste rank.',
        },
      ]
}

function normalizeTier(tier: BackendRewardTier): RewardTier {
  const boxName = getBoxName(tier)
  const rankTitle = getRewardTierPublicTitle(tier)
  const requiredUpTotal = getRewardTierRequiredAp(tier)

  return {
    code: tier.code,
    name: rankTitle,
    boxName,
    requiredUpTotal,
    status: tier.status,
    description: `Recompensas do ${rankTitle}.`,
    items: normalizeRewardItems(tier, boxName),
  }
}

function normalizePublicTier(tier: Omit<BackendRewardTier, 'status'>): RewardTier {
  return normalizeTier({
    ...tier,
    status: 'locked',
  })
}

function normalizeScale(response: BackendRewardScaleResponse): RewardScale {
  const nextRankRequiredAp = response.nextTier
    ? getRewardTierRequiredAp(response.nextTier)
    : undefined

  return {
    currentCycle: {
      cycleNumber: response.currentCycle.cycleNumber,
      accumulatedAp: response.currentCycle.accumulatedUp,
      status: response.currentCycle.status,
    },
    nextRank: response.nextTier
      ? {
          code: response.nextTier.code,
          name: getRewardTierPublicTitle(response.nextTier),
          requiredAp: nextRankRequiredAp ?? response.nextTier.requiredUpTotal,
          missingAp: Math.max(
            0,
            (nextRankRequiredAp ?? response.nextTier.requiredUpTotal) -
              response.currentCycle.accumulatedUp,
          ),
        }
      : null,
    tiers: response.tiers.map(normalizeTier),
  }
}

function createIdempotencyKey(prefix: string) {
  const randomId =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`

  return `${prefix}:${randomId}`
}

export async function getRewardScale() {
  const response = await apiRequest<BackendRewardScaleResponse>('/api/rewards/scale')

  return normalizeScale(response)
}

export async function getPublicRewardTiers() {
  const response = await apiRequest<BackendPublicRewardTiersResponse>('/api/rewards/tiers/public')

  return response.tiers.map(normalizePublicTier)
}

export function claimRewardTier(tierCode: string) {
  return apiRequest<unknown>(`/api/rewards/tiers/${encodeURIComponent(tierCode)}/claim`, {
    body: {},
    csrf: true,
    headers: {
      'Idempotency-Key': createIdempotencyKey('reward_tier_claim'),
    },
    method: 'POST',
  })
}
