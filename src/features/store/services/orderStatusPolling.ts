// Polling do status de um pedido Pix enquanto o modal aguarda o pagamento. Sempre
// passa pelo backend (POST /orders/:orderNumber/status), que consulta a Woovi quando o
// webhook nao chegou; o frontend nunca fala com a Woovi.
//
// - Cadeia de setTimeout: nunca ha duas requisicoes em paralelo.
// - Para de vez ao sair de pending_payment (pago, expirado, cancelado...), ao ser
//   parado (modal fechado/desmontado) ou apos maxDurationMs.
// - Aba oculta: intervalo mais longo; poke() antecipa a consulta ao voltar.

export const ORDER_STATUS_POLL_INTERVAL_MS = 7_000
export const ORDER_STATUS_POLL_HIDDEN_INTERVAL_MS = 30_000
export const ORDER_STATUS_POLL_MAX_DURATION_MS = 30 * 60 * 1000

type TimerHandle = ReturnType<typeof setTimeout>

export type OrderStatusPollerOptions<T extends { status: string }> = {
  fetchStatus: () => Promise<T>
  onUpdate: (order: T) => void
  intervalMs?: number
  hiddenIntervalMs?: number
  maxDurationMs?: number
  isHidden?: () => boolean
  now?: () => number
  schedule?: (callback: () => void, ms: number) => TimerHandle
  cancel?: (handle: TimerHandle) => void
}

export type OrderStatusPoller = {
  stop: () => void
  poke: () => void
  isRunning: () => boolean
}

export function isPaidOrderStatus(status: string) {
  return status === 'paid' || status === 'fulfilled'
}

export function shouldKeepPolling(status: string) {
  return status === 'pending_payment'
}

export function startOrderStatusPolling<T extends { status: string }>(options: OrderStatusPollerOptions<T>): OrderStatusPoller {
  const intervalMs = options.intervalMs ?? ORDER_STATUS_POLL_INTERVAL_MS
  const hiddenIntervalMs = options.hiddenIntervalMs ?? ORDER_STATUS_POLL_HIDDEN_INTERVAL_MS
  const maxDurationMs = options.maxDurationMs ?? ORDER_STATUS_POLL_MAX_DURATION_MS
  const now = options.now ?? (() => Date.now())
  const schedule = options.schedule ?? ((callback, ms) => setTimeout(callback, ms))
  const cancel = options.cancel ?? ((handle) => clearTimeout(handle))
  const startedAt = now()
  let stopped = false
  let inFlight = false
  let timer: TimerHandle | null = null

  function clearTimer() {
    if (timer !== null) {
      cancel(timer)
      timer = null
    }
  }

  function stop() {
    stopped = true
    clearTimer()
  }

  function scheduleNext(ms?: number) {
    if (stopped) return
    clearTimer()
    timer = schedule(tick, ms ?? (options.isHidden?.() ? hiddenIntervalMs : intervalMs))
  }

  async function tick() {
    timer = null
    if (stopped || inFlight) return
    if (now() - startedAt >= maxDurationMs) {
      stop()
      return
    }
    inFlight = true
    try {
      const order = await options.fetchStatus()
      if (stopped) return
      options.onUpdate(order)
      if (!shouldKeepPolling(order.status)) {
        stop()
        return
      }
    } catch {
      // Falha transitoria (rede/429/5xx): tenta de novo no proximo intervalo.
    } finally {
      inFlight = false
    }
    scheduleNext()
  }

  scheduleNext()

  return {
    stop,
    poke: () => {
      if (!stopped && !inFlight) scheduleNext(0)
    },
    isRunning: () => !stopped,
  }
}
