import { apiRequest } from '../../../services/api'
import { formatCurrencyFromCents } from '../../../data/storePackages'

type StorePackageMetadata = {
  publicBadge?: string | null
}

type BackendStorePackage = {
  code: string
  name: string
  upAmount: number
  bonusAmount: number
  priceCents: number
  currency: string
  displayOrder: number
  metadata?: StorePackageMetadata | null
}

type StorePackagesResponse = {
  packages: BackendStorePackage[]
}

export type StorePackage = {
  code: string
  name: string
  apAmount: number
  bonusAmount: number
  baseAmount: number
  priceCents: number
  currency: string
  displayOrder: number
  formattedPrice: string
  badge?: string
}

export type CreateOrderResponse = {
  order: {
    id: string
    orderNumber: string
    status: string
    packageCode: string
    packageName: string
    amountCents: number
    currency: string
    rewardType: string
    rewardAmount: number
    expiresAt: string | null
    createdAt: string
  }
  payment: {
    id: string
    status: string
    provider: string
    amountCents: number
    currency: string
    createdAt: string
  }
  pix: {
    status: string | null
    pixCopiaECola: string | null
    qrCodeImage: string | null
    expiresAt: string | null
    unavailableReason: string | null
  }
}

export type UserOrderSummary = {
  id: string
  orderNumber: string
  packageCode: string
  packageName: string
  apAmount: number
  priceCents: number
  formattedPrice: string
  currency: string
  status: string
  createdAt: string
  paidAt: string | null
  paymentProvider: string | null
  paymentStatus: string | null
}

type ListOrdersResponse = {
  orders: UserOrderSummary[]
  pagination: {
    page: number
    limit: number
    total: number
    totalPages: number
  }
}

type OrderStatusResponse = {
  order: UserOrderSummary
}

type SimulateApprovedPaymentResponse = {
  ok: true
  orderStatus: 'paid'
  message: string
}

function createIdempotencyKey(prefix: string) {
  const randomId =
    typeof crypto !== 'undefined' && 'randomUUID' in crypto
      ? crypto.randomUUID()
      : `${Date.now()}-${Math.random().toString(36).slice(2)}`

  return `${prefix}:${randomId}`
}

function normalizeStorePackage(storePackage: BackendStorePackage): StorePackage {
  return {
    code: storePackage.code,
    name: storePackage.name,
    apAmount: storePackage.upAmount,
    bonusAmount: storePackage.bonusAmount,
    baseAmount: storePackage.upAmount - storePackage.bonusAmount,
    priceCents: storePackage.priceCents,
    currency: storePackage.currency,
    displayOrder: storePackage.displayOrder,
    formattedPrice: formatCurrencyFromCents(storePackage.priceCents, storePackage.currency),
    badge: storePackage.metadata?.publicBadge ?? undefined,
  }
}

export async function listStorePackages() {
  const response = await apiRequest<StorePackagesResponse>('/api/store/packages')

  return response.packages.map(normalizeStorePackage)
}

// Folga acima do pior caso do backend (gateway Pix com timeout por chamada). Se o
// backend estourar, ele responde 503 antes disso; este teto so protege contra o
// backend nunca responder, evitando o "Gerando Pix..." preso para sempre.
const CREATE_ORDER_TIMEOUT_MS = 35_000

export function createPendingOrder(packageCode: string, cpfCnpj?: string) {
  return apiRequest<CreateOrderResponse>('/orders', {
    body: {
      packageCode,
      // Enviado apenas quando informado (somente numeros), exclusivamente ao backend
      // para a cobranca Pix. Nao e armazenado no banco.
      ...(cpfCnpj ? { cpfCnpj } : {}),
    },
    csrf: true,
    headers: {
      'Idempotency-Key': createIdempotencyKey('order_create'),
    },
    method: 'POST',
    timeoutMs: CREATE_ORDER_TIMEOUT_MS,
  })
}

export async function listCurrentUserOrders(page = 1, limit = 20) {
  const query = new URLSearchParams({ page: String(page), limit: String(limit) })
  const response = await apiRequest<ListOrdersResponse>(`/orders?${query.toString()}`)

  return response.orders
}

export async function getCurrentUserOrderStatus(orderNumber: string) {
  const response = await apiRequest<OrderStatusResponse>(
    `/orders/${encodeURIComponent(orderNumber)}/status`,
    {
      body: {},
      csrf: true,
      method: 'POST',
    },
  )

  return response.order
}

export function simulateApprovedPayment(orderNumber: string) {
  return apiRequest<SimulateApprovedPaymentResponse>('/dev/payments/simulate-approved', {
    body: {
      orderNumber,
    },
    method: 'POST',
  })
}
