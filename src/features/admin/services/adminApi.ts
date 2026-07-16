import { apiRequest } from '../../../services/api'
import type {
  AdminAuditLogsResponse,
  AdminChampionsResponse,
  AdminGameDeliveriesResponse,
  AdminListQuery,
  AdminMeResponse,
  AdminOrdersResponse,
  AdminSummaryResponse,
  AdminUsersResponse,
} from '../types/adminTypes'

function withQuery(path: string, query: AdminListQuery = {}) {
  const params = new URLSearchParams()
  Object.entries(query).forEach(([key, value]) => {
    if (value !== undefined && value !== '') params.set(key, String(value))
  })
  const serialized = params.toString()
  return serialized ? `${path}?${serialized}` : path
}

export const adminApi = {
  me: () => apiRequest<AdminMeResponse>('/admin/me'),
  getSummary: () => apiRequest<AdminSummaryResponse>('/admin/summary'),
  getUsers: (query?: AdminListQuery) => apiRequest<AdminUsersResponse>(withQuery('/admin/users', query)),
  getOrders: (query?: AdminListQuery) => apiRequest<AdminOrdersResponse>(withQuery('/admin/orders', query)),
  getGameDeliveries: (query?: AdminListQuery) => apiRequest<AdminGameDeliveriesResponse>(withQuery('/admin/game-deliveries', query)),
  getAuditLogs: (query?: AdminListQuery) => apiRequest<AdminAuditLogsResponse>(withQuery('/admin/audit-logs', query)),
  getChampions(month?: number, year?: number) {
    return apiRequest<AdminChampionsResponse>(withQuery('/api/admin/ranking/champions', { month, year }))
  },
}
