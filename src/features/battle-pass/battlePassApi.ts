import { apiRequest } from '../../services/api'
import type { CreateOrderResponse } from '../store/services/storeApi'
import type {
  BattlePassClaimBlockedReason,
  BattlePassReward,
  BattlePassRewardIcon,
  BattlePassStatus,
  BattlePassTrack,
} from './types/battlePassTypes'

type BackendBattlePassTrack = 'FREE' | 'PREMIUM'
type BackendBattlePassRewardState =
  | 'CLAIMED'
  | 'AVAILABLE'
  | 'LOCKED'
  | 'PREMIUM_REQUIRED'
type BackendBattlePassClaimBlockedReason =
  | 'NONE'
  | 'DISCORD_REQUIRED'
  | 'NOT_STARTED'
  | 'PREMIUM_REQUIRED'
  | 'LEVEL_LOCKED'
  | 'ALREADY_CLAIMED'
  | 'GAME_ACCOUNT_REQUIRED'

type BackendBattlePassReward = Omit<Partial<BattlePassReward>, 'track' | 'state' | 'claimBlockedReason'> & {
  level: number
  track: BackendBattlePassTrack
  name: string
  quantity: number
  state: BackendBattlePassRewardState
  claimBlockedReason: BackendBattlePassClaimBlockedReason
}

type BackendBattlePassStatus = Omit<BattlePassStatus, 'rewardsFree' | 'rewardsPremium'> & {
  rewardsFree: BackendBattlePassReward[]
  rewardsPremium: BackendBattlePassReward[]
}

type BattlePassClaimResponse = {
  claim: {
    id: string
    level: number
    track: BackendBattlePassTrack
    claimedAt: string
  }
  status: BackendBattlePassStatus
}

function normalizeTrack(track: BackendBattlePassTrack): BattlePassTrack {
  return track.toLowerCase() as BattlePassTrack
}

function normalizeState(state: BackendBattlePassRewardState): BattlePassReward['state'] {
  return state.toLowerCase().replaceAll('_', '-') as BattlePassReward['state']
}

function normalizeBlockedReason(reason: BackendBattlePassClaimBlockedReason): BattlePassClaimBlockedReason {
  return reason.toLowerCase().replaceAll('_', '-') as BattlePassClaimBlockedReason
}

function normalizeReward(reward: BackendBattlePassReward): BattlePassReward {
  return {
    ...reward,
    track: normalizeTrack(reward.track),
    rewardType: reward.rewardType ?? 'ITEM',
    itemId: reward.itemId ?? null,
    icon: reward.icon ?? ('chest' as BattlePassRewardIcon),
    iconUrl: reward.iconUrl ?? null,
    state: normalizeState(reward.state),
    claimBlockedReason: normalizeBlockedReason(reward.claimBlockedReason),
    claimedAt: reward.claimedAt ?? null,
  }
}

function normalizeStatus(status: BackendBattlePassStatus): BattlePassStatus {
  return {
    ...status,
    rewardsFree: status.rewardsFree.map(normalizeReward),
    rewardsPremium: status.rewardsPremium.map(normalizeReward),
  }
}

export async function getBattlePassStatus() {
  return normalizeStatus(await apiRequest<BackendBattlePassStatus>('/api/battle-pass/status', {
    body: {},
    csrf: true,
    method: 'POST',
  }))
}

export async function startBattlePass() {
  return normalizeStatus(await apiRequest<BackendBattlePassStatus>('/api/battle-pass/start', {
    body: {},
    csrf: true,
    method: 'POST',
  }))
}

export async function claimBattlePassReward(level: number, track: BattlePassTrack) {
  const response = await apiRequest<BattlePassClaimResponse>('/api/battle-pass/claims', {
    body: { level, track: track.toUpperCase() },
    csrf: true,
    headers: {
      'Idempotency-Key': `battle-pass:${track}:${level}:${crypto.randomUUID()}`,
    },
    method: 'POST',
  })

  return {
    ...response,
    status: normalizeStatus(response.status),
  }
}

// Folga acima do pior caso do backend (gateway Pix com timeout por chamada), igual
// ao usado na compra de Royal Coin — evita o modal preso em "Gerando Pix..." caso
// o backend nunca responda.
const CREATE_PREMIUM_ORDER_TIMEOUT_MS = 35_000

export function createBattlePassPremiumOrder() {
  return apiRequest<CreateOrderResponse>('/api/battle-pass/premium/order', {
    body: {},
    csrf: true,
    headers: {
      'Idempotency-Key': `battle_pass_premium_order:${crypto.randomUUID()}`,
    },
    method: 'POST',
    timeoutMs: CREATE_PREMIUM_ORDER_TIMEOUT_MS,
  })
}

export type BattlePassPendingPremiumOrder =
  | { state: 'pending'; order: CreateOrderResponse }
  | { state: 'none' | 'active' | 'held' | 'unavailable'; order: null }

// Recupera o Pix Premium pendente da conta (apos fechar o modal ou o navegador).
// Nunca cria cobranca.
export function getBattlePassPendingPremiumOrder() {
  return apiRequest<BattlePassPendingPremiumOrder>('/api/battle-pass/premium/order/pending', {
    body: {},
    csrf: true,
    method: 'POST',
  })
}
