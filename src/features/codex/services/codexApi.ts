import { apiRequest } from '../../../services/api'
import type { CodexItemDetails, CodexItemsResponse, CodexItemSource } from '../types/codexTypes'

type ListCodexItemsInput = {
  limit?: number
  page?: number
  search?: string
  source?: CodexItemSource
  itemTypes?: number[]
}

export async function listCodexItems(input: ListCodexItemsInput) {
  const params = new URLSearchParams()

  params.set('page', String(input.page ?? 1))
  params.set('limit', String(input.limit ?? 60))

  if (input.search?.trim()) {
    params.set('search', input.search.trim())
  }

  if (input.source) {
    params.set('source', input.source)
  }

  if (input.itemTypes && input.itemTypes.length > 0) {
    params.set('itemType', input.itemTypes.join(','))
  }

  return apiRequest<CodexItemsResponse>(`/api/codex/items?${params.toString()}`)
}

export async function getCodexItem(id: number) {
  return apiRequest<CodexItemDetails>(`/api/codex/items/${id}`)
}
