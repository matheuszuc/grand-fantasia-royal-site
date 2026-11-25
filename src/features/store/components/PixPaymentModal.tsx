import { useEffect, useRef, useState, type MouseEvent } from 'react'
import Button from '../../../components/ui/Button'
import { useTranslation } from '../../../i18n'
import {
  getCurrentUserOrderStatus,
  simulateApprovedPayment,
  type CreateOrderResponse,
  type UserOrderSummary,
} from '../services/storeApi'
import { isPaidOrderStatus, shouldKeepPolling, startOrderStatusPolling } from '../services/orderStatusPolling'

export type PixPaymentModalSummaryRow = {
  label: string
  value: string
}

type PixPaymentModalProps = {
  order: CreateOrderResponse
  kicker: string
  summaryRows: PixPaymentModalSummaryRow[]
  onClose: () => void
  /** Called once, the first time the polled order status flips to paid/fulfilled. */
  onPaid?: (order: UserOrderSummary) => void
}

// Modal generico de pagamento Pix (QR + copia-e-cola + polling de status), extraido
// da compra de Royal Coin para ser reutilizado por qualquer fluxo que crie um Order
// via /orders-like endpoints (ex.: compra do Passe Premium).
export default function PixPaymentModal({ order, kicker, summaryRows, onClose, onPaid }: PixPaymentModalProps) {
  const { t } = useTranslation()
  const [copyMessage, setCopyMessage] = useState<string>()
  const [isSimulatingPayment, setIsSimulatingPayment] = useState(false)
  const [simulationMessage, setSimulationMessage] = useState<string>()
  const [statusError, setStatusError] = useState<string>()
  const [statusOrder, setStatusOrder] = useState<UserOrderSummary>()
  const expiresAt = statusOrder ? statusOrder.expiresAt : order.pix.expiresAt
  const [expiredAt, setExpiredAt] = useState<string | null>(null)

  useEffect(() => {
    if (!expiresAt) return
    const expirationTime = Date.parse(expiresAt)
    if (!Number.isFinite(expirationTime)) return

    let timer: number | undefined
    function updateExpiration() {
      const delay = expirationTime - Date.now()
      if (delay <= 0) setExpiredAt(expiresAt)
      else timer = window.setTimeout(updateExpiration, Math.min(delay, 2_147_483_647))
    }
    updateExpiration()
    return () => window.clearTimeout(timer)
  }, [expiresAt])

  const orderStatus = statusOrder?.status ?? order.order.status
  const currentStatus = orderStatus === 'pending_payment' && expiresAt && expiresAt === expiredAt
    ? 'expired'
    : orderStatus
  const isPaid = isPaidOrderStatus(currentStatus)
  const isWaiting = currentStatus === 'pending_payment'
  const statusLabel = isPaid ? t.store.orderPaid : isWaiting ? t.store.orderWaiting
    : t.charges.statuses[currentStatus] ?? currentStatus
  const pixUnavailable = order.pix.unavailableReason && !order.pix.pixCopiaECola && !order.pix.qrCodeImage
  const canSimulateApprovedPayment = import.meta.env.DEV && isWaiting
  const pixDescription = isPaid ? t.store.paidDescription : isWaiting
    ? pixUnavailable || t.store.pixWaiting
    : t.store.pixClosed

  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === 'Escape') {
        onClose()
      }
    }

    window.addEventListener('keydown', handleKeyDown)

    return () => window.removeEventListener('keydown', handleKeyDown)
  }, [onClose])

  const paidNotifiedRef = useRef(false)
  const orderNumber = order.order.orderNumber
  const initialStatus = order.order.status

  useEffect(() => {
    if (statusOrder && isPaidOrderStatus(statusOrder.status) && !paidNotifiedRef.current) {
      paidNotifiedRef.current = true
      onPaid?.(statusOrder)
      window.dispatchEvent(
        new CustomEvent('grand-fantasia-royal:payment-updated', {
          detail: { orderNumber },
        }),
      )
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [statusOrder?.status])

  // Polling real enquanto o Pix aguarda pagamento: se o webhook da Woovi nao chegar,
  // o backend confirma o pagamento na consulta de status. Para ao pagar/fechar.
  useEffect(() => {
    if (!shouldKeepPolling(initialStatus) || pixUnavailable) return undefined

    const poller = startOrderStatusPolling({
      fetchStatus: () => getCurrentUserOrderStatus(orderNumber),
      onUpdate: setStatusOrder,
      isHidden: () => document.visibilityState === 'hidden',
    })
    const handleVisibility = () => {
      if (document.visibilityState === 'visible') poller.poke()
    }
    document.addEventListener('visibilitychange', handleVisibility)

    return () => {
      poller.stop()
      document.removeEventListener('visibilitychange', handleVisibility)
    }
  }, [orderNumber, initialStatus, pixUnavailable])

  function handleBackdropClick(event: MouseEvent<HTMLDivElement>) {
    if (event.target === event.currentTarget) {
      onClose()
    }
  }

  async function handleCopyPixCode() {
    if (!order.pix.pixCopiaECola) {
      return
    }

    await navigator.clipboard.writeText(order.pix.pixCopiaECola)
    setCopyMessage(t.store.pixCopied)
  }

  async function refreshOrderStatus() {
    const nextOrder = await getCurrentUserOrderStatus(order.order.orderNumber)
    setStatusOrder(nextOrder)

    return nextOrder
  }

  async function handleSimulateApprovedPayment() {
    setIsSimulatingPayment(true)
    setSimulationMessage(undefined)
    setStatusError(undefined)

    try {
      const result = await simulateApprovedPayment(order.order.orderNumber)
      // O efeito de "pago" dispara payment-updated uma unica vez.
      await refreshOrderStatus()
      setSimulationMessage(result.message)
    } catch {
      setStatusError(t.store.simulateError)
    } finally {
      setIsSimulatingPayment(false)
    }
  }

  return (
    <div className="panel-modal-backdrop" onMouseDown={handleBackdropClick} role="presentation">
      <div
        aria-labelledby="pix-payment-modal-title"
        aria-modal="true"
        className="panel-modal store-order-modal"
        role="dialog"
      >
        <button
          aria-label={t.store.closeOrder}
          className="panel-modal-close"
          onClick={onClose}
          type="button"
        >
          <i className="bx bx-x" aria-hidden="true" />
        </button>

        <p className="panel-card-kicker">{kicker}</p>
        <h2 id="pix-payment-modal-title">{statusLabel}</h2>
        <p>{t.store.orderCreated} {order.order.orderNumber} {t.store.orderCreatedNote}</p>

        <div className="store-order-summary" aria-label={t.store.orderSummaryLabel}>
          {summaryRows.map((row) => (
            <div key={row.label}>
              <span>{row.label}</span>
              <strong>{row.value}</strong>
            </div>
          ))}
          <div>
            <span>{t.store.statusLabel}</span>
            <strong>{statusLabel}</strong>
          </div>
        </div>

        {isWaiting && order.pix.qrCodeImage && (
          <div className="store-pix-qr">
            <img alt={t.store.pixQrAlt} src={order.pix.qrCodeImage} />
          </div>
        )}

        {isWaiting && order.pix.pixCopiaECola && (
          <div className="store-pix-copy">
            <span>{t.store.pixCopiaECola}</span>
            <textarea readOnly value={order.pix.pixCopiaECola} />
          </div>
        )}

        <div className="store-order-warning">
          {pixDescription}
        </div>

        {copyMessage && <div className="store-order-status-note">{copyMessage}</div>}
        {simulationMessage && <div className="store-order-status-note">{simulationMessage}</div>}
        {statusError && <div className="store-order-status-note store-order-status-error">{statusError}</div>}

        <div className="store-order-actions">
          {isWaiting && order.pix.pixCopiaECola && (
            <Button onClick={handleCopyPixCode} variant="secondary">
              <i className="bx bx-copy text-xl" aria-hidden="true" />
              {t.store.copyPix}
            </Button>
          )}
          {canSimulateApprovedPayment && (
            <Button
              disabled={isSimulatingPayment}
              onClick={handleSimulateApprovedPayment}
              variant="secondary"
            >
              <i className="bx bx-check-circle text-xl" aria-hidden="true" />
              {isSimulatingPayment ? t.store.simulating : t.store.simulatePayment}
            </Button>
          )}
          <Button onClick={onClose} variant="primary">
            {t.store.confirm}
          </Button>
        </div>
      </div>
    </div>
  )
}
