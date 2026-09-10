import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { renderToStaticMarkup } from 'react-dom/server'
import { JSDOM } from 'jsdom'
import * as responseContract from '../src/features/store/services/orderResponse.ts'
import * as amounts from '../src/data/storePackages.ts'

function load(file, dependencies = {}) {
  const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('import.meta.env', '({})')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
  const exports = {}
  new Function('require', 'exports', 'React', js)(id => {
    if (id === 'react') return React
    const dependency = dependencies[id] ?? {}
    return 'default' in dependency ? { __esModule: true, ...dependency } : dependency
  }, exports, React)
  return exports
}

const valid = {
  order: { id: 'order-1', orderNumber: 'ROYAL-1', status: 'pending_payment', packageCode: 'coins', packageName: 'Coins', amountCents: 1500, currency: 'BRL', rewardType: 'royal_coin', rewardAmount: 1600, expiresAt: null, createdAt: '2026-09-10' },
  payment: { id: 'payment-1', status: 'pending', provider: 'woovi', amountCents: 1500, currency: 'BRL', createdAt: '2026-09-10' },
  pix: { status: 'pending', pixCopiaECola: 'pix-fixture', qrCodeImage: null, expiresAt: null, unavailableReason: null },
}

test('POST /orders valida JSON antes de liberar o pedido para o estado da Loja', async t => {
  const api = load('src/services/api.ts')
  const store = load('src/features/store/services/storeApi.ts', {
    '../../../services/api': api, '../../../data/storePackages': amounts, './orderResponse': responseContract,
  })
  let payload = valid
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url.endsWith('/auth/csrf')) return Response.json({ csrfToken: 'csrf-fixture' })
    assert.ok(url.endsWith('/orders'))
    assert.equal(options.method, 'POST')
    assert.equal(JSON.parse(options.body).cpfCnpj, '12345678901')
    assert.equal(options.headers.get('X-CSRF-Token'), 'csrf-fixture')
    return Response.json(payload, { status: 201 })
  })
  assert.equal((await store.createPendingOrder('coins', '12345678901')).order.rewardAmount, 1600)
  for (const invalid of [{}, { type: 'payment-updated' }, { statusCode: 201, body: valid }, { ...valid, order: undefined }, { ...valid, order: { ...valid.order, rewardAmount: undefined } }, { ...valid, pix: null }]) {
    payload = invalid
    await assert.rejects(store.createPendingOrder('coins', '12345678901'), error => error.code === 'INVALID_ORDER_RESPONSE')
  }
})

test('modal trata resposta sem order/rewardAmount sem quebrar a renderizacao', () => {
  const page = load('src/pages/UserStore.tsx', {
    '../i18n': { useTranslation: () => ({ t: { store: {} } }) },
    '../features/store/services/orderResponse': responseContract,
    '../components/ui/Alert': { default: ({ children }) => React.createElement('div', { role: 'alert' }, children) },
    '../components/ui/Button': { default: ({ children }) => React.createElement('button', {}, children) },
    '../data/storePackages': amounts,
    '../features/store/components/PixPaymentModal': { default: ({ order }) => React.createElement('div', {}, order.pix.pixCopiaECola) },
  })
  for (const order of [{}, undefined, { ...valid, order: { ...valid.order, rewardAmount: undefined } }]) {
    const html = renderToStaticMarkup(React.createElement(page.PendingOrderModal, { details: { order, storePackage: {} }, onClose() {} }))
    assert.match(html, /role="alert"/)
    assert.match(html, /Confira seus pedidos/)
  }
  assert.match(renderToStaticMarkup(React.createElement(page.PendingOrderModal, { details: { order: valid, storePackage: {} }, onClose() {} })), /pix-fixture/)
})

test('Error Boundary captura erro real de render e apresenta mensagem e navegacao', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://gfroyal.com' })
  const savedWindow = globalThis.window, savedDocument = globalThis.document, savedAct = globalThis.IS_REACT_ACT_ENVIRONMENT
  globalThis.window = dom.window; globalThis.document = dom.window.document; globalThis.IS_REACT_ACT_ENVIRONMENT = true
  const Boundary = load('src/features/store/components/PurchaseErrorBoundary.tsx').default
  const caught = []
  const root = createRoot(document.getElementById('root'), { onCaughtError: e => caught.push(e) })
  t.after(async () => { await act(async () => root.unmount()); dom.window.close(); globalThis.window = savedWindow; globalThis.document = savedDocument; globalThis.IS_REACT_ACT_ENVIRONMENT = savedAct })
  function BrokenPurchase() { throw new TypeError('fixture rewardAmount') }
  await act(async () => root.render(React.createElement(Boundary, {}, React.createElement(BrokenPurchase))))
  assert.equal(caught.length, 1)
  assert.match(document.querySelector('[role="alert"]').textContent, /Não foi possível exibir a Loja/)
  assert.match(document.body.textContent, /confira seus pedidos/)
  assert.equal(document.querySelector('a').getAttribute('href'), '/painel')
  assert.doesNotMatch(document.body.textContent, /TypeError|rewardAmount/)
})
