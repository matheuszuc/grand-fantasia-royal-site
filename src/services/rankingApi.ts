import { apiRequest } from './api'

export type RankingEntry = {
  position: number
  playerName: string
  className: string
  points: number
  winCount: number
  loseCount: number
  mvpCount: number
  avatarKey?: string | null
}

type RankingResponse = {
  ranking: RankingEntry[]
}

export type MonthlyRankingResult = {
  // Mantido por compatibilidade; a season atual fica sempre disponivel.
  available: boolean
  ranking: RankingEntry[]
}

function searchQuery(search?: string) {
  const trimmed = search?.trim()
  return trimmed ? `?search=${encodeURIComponent(trimmed)}` : ''
}

// Busca o Hall da Fama (top 50 por pontos). search opcional filtra por nome de
// personagem (busca parcial, case-insensitive, resolvida no backend).
export async function getMvpRanking(search?: string) {
  const response = await apiRequest<RankingResponse>(`/api/ranking/mvp${searchQuery(search)}`)

  return response.ranking
}

// Ranking do ciclo atual (diferenca contra o snapshot do inicio do ciclo).
export async function getMonthlyMvpRanking(search?: string) {
  return apiRequest<MonthlyRankingResult>(`/api/ranking/mvp/monthly${searchQuery(search)}`)
}

export type RecordCategory = 'kill' | 'damage' | 'altar_damage' | 'cure' | 'score'

export type RecordEntry = {
  category: RecordCategory
  // null = ninguem tem recorde nesta categoria ainda.
  holder: { playerName: string; className: string; value: number } | null
}

// Recordes de todos os tempos: um detentor por categoria (nao e ranking).
export async function getRankingRecords() {
  const response = await apiRequest<{ records: RecordEntry[] }>('/api/ranking/records')

  return response.records
}
