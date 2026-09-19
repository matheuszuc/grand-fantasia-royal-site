export type AdminMeResponse = { ok: true; role: 'ADMIN' }

export type AdminPagination = {
  page: number
  pageSize: number
  total: number
  totalPages: number
}

export type AdminListQuery = {
  page?: number
  pageSize?: number
  [key: string]: string | number | boolean | undefined
}

export type AdminUser = {
  id: string
  name: string
  email: string
  role: string
  status: string
  emailVerified: boolean
  discordLinked: boolean
  discordUsername: string | null
  gameAccount: { gameLogin: string; status: string; linkedAt: string | null } | null
  createdAt: string
  lastLoginAt: string | null
}

export type AdminUsersResponse = { users: AdminUser[]; pagination: AdminPagination }

export type AdminOrder = {
  id: string
  orderNumber: string
  userName: string
  userEmail: string
  packageName: string
  packageCode: string
  amountCents: number
  currency: string
  rewardAmount: number
  status: string
  provider: string | null
  paymentStatus: string | null
  externalPaymentId: string | null
  txid: string | null
  expiresAt: string | null
  createdAt: string
  paidAt: string | null
}

export type AdminOrdersResponse = { orders: AdminOrder[]; pagination: AdminPagination }

export type AdminGameDelivery = {
  id: string
  userName: string
  userEmail: string
  type: string
  source: string
  status: string
  rewardTierCode: string | null
  battlePassLevel: number | null
  battlePassTrack: 'FREE' | 'PREMIUM' | null
  gameLogin: string | null
  itemId: number | null
  quantity: number | null
  domainReference: string | null
  attempts: number
  lastError: string | null
  createdAt: string
  deliveredAt: string | null
}

export type AdminGameDeliveriesResponse = { deliveries: AdminGameDelivery[]; pagination: AdminPagination }

export type AdminAuditLog = {
  id: string
  eventType: string
  entityType: string
  entityId: string | null
  actorType: string
  actorId: string | null
  userId: string | null
  userName: string | null
  userEmail: string | null
  orderId: string | null
  success: boolean
  reason: string | null
  ipAddress: string | null
  metadata: unknown
  createdAt: string
}

export type AdminAuditLogsResponse = { logs: AdminAuditLog[]; pagination: AdminPagination }

export type AdminChampion = {
  position: number
  playerName: string
  className: string
  points: number
  winCount: number
  loseCount: number
  mvpCount: number
  championMonth: number
  championYear: number
}

export type AdminChampionsResponse = { champions: AdminChampion[] }

export type AdminSummaryResponse = {
  period: { month: number; year: number }
  metrics: {
    totalUsers: number
    activeUsers: number
    verifiedUsers: number
    discordUsers: number
    pendingOrders: number
    monthlyPaidOrders: number
    monthlyRevenueCents: number
    monthlyRoyalCoin: number
    pendingDeliveries: number
    failedDeliveries: number
    monthlyDailyClaims: number
  }
  recentOrders: Array<Pick<AdminOrder, 'id' | 'orderNumber' | 'userName' | 'userEmail' | 'amountCents' | 'currency' | 'status' | 'createdAt'>>
  recentDeliveries: Array<Pick<AdminGameDelivery, 'id' | 'userName' | 'userEmail' | 'type' | 'status' | 'gameLogin' | 'itemId' | 'createdAt'> & { itemQuantity: number | null }>
  recentAuditLogs: Array<Pick<AdminAuditLog, 'id' | 'eventType' | 'success' | 'createdAt'>>
  latestSnapshot: { month: number; year: number; createdAt: string } | null
}
