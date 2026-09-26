import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

import {
  ORDER_STATUS_POLL_HIDDEN_INTERVAL_MS,
  ORDER_STATUS_POLL_INTERVAL_MS,
  startOrderStatusPolling,
} from '../src/features/store/services/orderStatusPolling.ts'

// Relogio/agenda falsos: controle total sobre quando cada tick roda.
function fakeClock() {
  let now = 0
  let nextId = 1
  const timers = new Map()
  return {
    now: () => now,
    schedule: (callback, ms) => {
      const id = nextId++
      timers.set(id, { callback, at: now + ms })
      return id
    },
    cancel: (id) => timers.delete(id),
    pending: () => [...timers.values()].map((timer) => timer.at - now),
    async advance(ms) {
      now += ms
      for (const [id, timer] of [...timers]) {
        if (timer.at <= now) {
          timers.delete(id)
          await timer.callback()
        }
      }
    },
  }
}

const flush = () => new Promise((resolve) => setImmediate(resolve))

test('consulta periodicamente enquanto pending e para ao ficar pago', async () => {
  const clock = fakeClock()
  const statuses = ['pending_payment', 'pending_payment', 'paid', 'paid']
  const updates = []
  let calls = 0
  const poller = startOrderStatusPolling({
    fetchStatus: async () => ({ status: statuses[calls++] }),
    onUpdate: (order) => updates.push(order.status),
    ...clock,
  })

  assert.deepEqual(clock.pending(), [ORDER_STATUS_POLL_INTERVAL_MS], 'primeira consulta so apos o intervalo')
  for (let i = 0; i < 5; i += 1) {
    await clock.advance(ORDER_STATUS_POLL_INTERVAL_MS)
    await flush()
  }
  assert.equal(calls, 3)
  assert.deepEqual(updates, ['pending_payment', 'pending_payment', 'paid'])
  assert.equal(poller.isRunning(), false)
  assert.deepEqual(clock.pending(), [], 'nenhum timer sobrando')
})

test('stop() (modal fechado/desmontado) cancela o timer e ignora resposta atrasada', async () => {
  const clock = fakeClock()
  let resolveFetch
  const updates = []
  const poller = startOrderStatusPolling({
    fetchStatus: () => new Promise((resolve) => { resolveFetch = resolve }),
    onUpdate: (order) => updates.push(order.status),
    ...clock,
  })
  const tick = clock.advance(ORDER_STATUS_POLL_INTERVAL_MS)
  poller.stop()
  resolveFetch({ status: 'paid' })
  await tick
  await flush()
  assert.deepEqual(updates, [])
  assert.deepEqual(clock.pending(), [])
})

test('nunca faz duas requisicoes concorrentes', async () => {
  const clock = fakeClock()
  let active = 0
  let maxActive = 0
  let release
  const poller = startOrderStatusPolling({
    fetchStatus: async () => {
      active += 1
      maxActive = Math.max(maxActive, active)
      await new Promise((resolve) => { release = resolve })
      active -= 1
      return { status: 'pending_payment' }
    },
    onUpdate: () => {},
    ...clock,
  })
  const first = clock.advance(ORDER_STATUS_POLL_INTERVAL_MS)
  poller.poke()
  poller.poke()
  await clock.advance(0)
  release()
  await first
  await flush()
  assert.equal(maxActive, 1)
  poller.stop()
})

test('erro transitorio nao encerra; aba oculta usa intervalo maior; poke antecipa', async () => {
  const clock = fakeClock()
  let hidden = false
  let calls = 0
  const poller = startOrderStatusPolling({
    fetchStatus: async () => {
      calls += 1
      if (calls === 1) throw new Error('network')
      return { status: 'pending_payment' }
    },
    onUpdate: () => {},
    isHidden: () => hidden,
    ...clock,
  })
  await clock.advance(ORDER_STATUS_POLL_INTERVAL_MS)
  await flush()
  assert.equal(calls, 1)
  assert.deepEqual(clock.pending(), [ORDER_STATUS_POLL_INTERVAL_MS])

  hidden = true
  await clock.advance(ORDER_STATUS_POLL_INTERVAL_MS)
  await flush()
  assert.deepEqual(clock.pending(), [ORDER_STATUS_POLL_HIDDEN_INTERVAL_MS])

  poller.poke()
  assert.deepEqual(clock.pending(), [0])
  poller.stop()
})

test('para apos a duracao maxima', async () => {
  const clock = fakeClock()
  let calls = 0
  const poller = startOrderStatusPolling({
    fetchStatus: async () => { calls += 1; return { status: 'pending_payment' } },
    onUpdate: () => {},
    maxDurationMs: 20_000,
    ...clock,
  })
  for (let i = 0; i < 6; i += 1) {
    await clock.advance(ORDER_STATUS_POLL_INTERVAL_MS)
    await flush()
  }
  assert.equal(calls, 2)
  assert.equal(poller.isRunning(), false)
})

test('status terminal nao pago (expirado) tambem encerra', async () => {
  const clock = fakeClock()
  const poller = startOrderStatusPolling({
    fetchStatus: async () => ({ status: 'expired' }),
    onUpdate: () => {},
    ...clock,
  })
  await clock.advance(ORDER_STATUS_POLL_INTERVAL_MS)
  await flush()
  assert.equal(poller.isRunning(), false)
})

test('PixPaymentModal liga o polling ao backend, limpa no unmount e dispara payment-updated', async () => {
  const modal = await readFile(new URL('../src/features/store/components/PixPaymentModal.tsx', import.meta.url), 'utf8')
  assert.match(modal, /startOrderStatusPolling\(\{\s*fetchStatus: \(\) => getCurrentUserOrderStatus\(orderNumber\)/)
  assert.match(modal, /poller\.stop\(\)/)
  assert.match(modal, /removeEventListener\('visibilitychange'/)
  assert.match(modal, /grand-fantasia-royal:payment-updated/)
  assert.equal(modal.match(/grand-fantasia-royal:payment-updated/g).length, 1, 'evento disparado em um unico lugar')
  assert.doesNotMatch(modal, /api.woovi|openpix.com|WOOVI_APP_ID/i, 'frontend nunca consulta a Woovi diretamente')
})
