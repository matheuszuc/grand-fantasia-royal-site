import { apiRequest } from '../../services/api'

export type DailyLoginRewardState = 'claimed' | 'available' | 'locked'

type BackendDailyLoginRewardState = 'CLAIMED' | 'AVAILABLE' | 'LOCKED'

type BackendDailyLoginStatus = {
  season: {
    id: string
    year: number
    month: number
    startsAt: string
    endsAt: string
  }
  progress: {
    currentDay: number
    lastVisitDate: string | null
    totalDays: number
  }
  requirements: {
    discordLinked: boolean
  }
  rewards: Array<{
    day: number
    itemId: number
    quantity: number
    name: string
    iconUrl: string | null
    state: BackendDailyLoginRewardState
    claimedAt: string | null
  }>
}

export type DailyLoginStatus = {
  season: BackendDailyLoginStatus['season']
  progress: BackendDailyLoginStatus['progress']
  requirements: BackendDailyLoginStatus['requirements']
  rewards: Array<{
    day: number
    itemId: number
    quantity: number
    name: string
    iconUrl: string | null
    state: DailyLoginRewardState
    claimedAt: string | null
  }>
}

type DailyLoginClaimResponse = {
  claim: {
    id: string
    day: number
    claimedAt: string
  }
  status: BackendDailyLoginStatus
}

const visitPromises = new Map<string, Promise<DailyLoginStatus>>()

function createIdempotencyKey(prefix: string) {
  const randomId =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`

  return `${prefix}:${randomId}`
}

function getSaoPauloDateKey() {
  return new Intl.DateTimeFormat('en-CA', {
    day: '2-digit',
    month: '2-digit',
    timeZone: 'America/Sao_Paulo',
    year: 'numeric',
  }).format(new Date())
}

function normalizeState(state: BackendDailyLoginRewardState): DailyLoginRewardState {
  return state.toLowerCase() as DailyLoginRewardState
}

function normalizeStatus(status: BackendDailyLoginStatus): DailyLoginStatus {
  return {
    ...status,
    rewards: status.rewards.map((reward) => ({
      ...reward,
      state: normalizeState(reward.state),
    })),
  }
}

export async function getDailyLoginStatus() {
  const status = await apiRequest<BackendDailyLoginStatus>('/api/daily-login/status', {
    body: {},
    csrf: true,
    method: 'POST',
  })

  return normalizeStatus(status)
}

export async function registerDailyLoginVisit() {
  const status = await apiRequest<BackendDailyLoginStatus>('/api/daily-login/visit', {
    body: {},
    csrf: true,
    method: 'POST',
  })

  return normalizeStatus(status)
}

export function registerDailyLoginVisitOnce(userId: string) {
  const key = `${userId}:${getSaoPauloDateKey()}`
  const existing = visitPromises.get(key)

  if (existing) {
    return existing
  }

  const promise = registerDailyLoginVisit().catch((error) => {
    visitPromises.delete(key)
    throw error
  })

  visitPromises.set(key, promise)
  return promise
}

export async function claimDailyLoginReward(day: number) {
  const response = await apiRequest<DailyLoginClaimResponse>(
    `/api/daily-login/claims/${encodeURIComponent(String(day))}`,
    {
      body: {},
      csrf: true,
      headers: {
        'Idempotency-Key': createIdempotencyKey('daily_login_claim'),
      },
      method: 'POST',
    },
  )

  return {
    ...response,
    status: normalizeStatus(response.status),
  }
}
