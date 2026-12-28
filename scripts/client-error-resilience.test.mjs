import assert from 'node:assert/strict'
import test from 'node:test'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import React, { act } from 'react'
import { createRoot } from 'react-dom/client'
import { JSDOM } from 'jsdom'

const dom = new JSDOM('<!doctype html><html><head></head><body></body></html>', { url: 'https://gfroyal.com/login?email=x' })
globalThis.window = dom.window
globalThis.document = dom.window.document
globalThis.HTMLElement = dom.window.HTMLElement
Object.defineProperty(globalThis, 'navigator', { value: dom.window.navigator, configurable: true })
globalThis.IS_REACT_ACT_ENVIRONMENT = true

function load(file, dependencies = {}, env = '({})') {
  const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('import.meta.env', env)
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 } }).outputText
  const exports = {}
  new Function('require', 'exports', 'React', js)(id => {
    if (id === 'react') return React
    const dependency = dependencies[id] ?? {}
    return 'default' in dependency ? { __esModule: true, ...dependency } : dependency
  }, exports, React)
  return exports
}

async function render(element) {
  const container = document.createElement('div')
  document.body.appendChild(container)
  const root = createRoot(container)
  await act(async () => root.render(element))
  return { container, root }
}

test.after(() => dom.window.close())

const flush = () => act(async () => { await new Promise(resolve => setTimeout(resolve, 0)) })

test('ErrorBoundary global renderiza fallback traduzido quando um filho lanca', async t => {
  const reported = []
  const { default: AppErrorBoundary } = load('src/components/errors/AppErrorBoundary.tsx', {
    '../../utils/clientErrorReporter': { reportClientError: (error, source) => reported.push([error.message, source]) },
  })
  t.mock.method(console, 'error', () => undefined)
  function Broken() { throw new Error('render exploded') }

  window.localStorage.setItem('su_lang', 'es')
  const { container, root } = await render(React.createElement(AppErrorBoundary, null, React.createElement(Broken)))

  assert.match(container.textContent, /Algo salió mal/)
  const buttons = [...container.querySelectorAll('button')].map(button => button.textContent)
  assert.deepEqual(buttons, ['Recargar', 'Volver al inicio'])
  assert.deepEqual(reported, [['render exploded', 'boundary']])

  window.localStorage.removeItem('su_lang')
  await act(async () => root.unmount())
})

test('fallback do ErrorBoundary nao depende do i18n e cobre os 4 idiomas', t => {
  const { resolveFallbackCopy } = load('src/components/errors/AppErrorBoundary.tsx', { '../../utils/clientErrorReporter': {} })
  const titles = {}
  for (const lang of ['pt-BR', 'en-US', 'es', 'fr']) {
    window.localStorage.setItem('su_lang', lang)
    titles[lang] = resolveFallbackCopy().reload
  }
  window.localStorage.setItem('su_lang', 'xx')
  t.mock.getter(navigator, 'language', () => 'de-DE')
  assert.equal(resolveFallbackCopy().home, 'Voltar ao início')
  window.localStorage.removeItem('su_lang')
  assert.deepEqual(titles, { 'pt-BR': 'Recarregar', 'en-US': 'Reload', es: 'Recargar', fr: 'Recharger' })
  const source = readFileSync(new URL('../src/components/errors/AppErrorBoundary.tsx', import.meta.url), 'utf8')
  assert.doesNotMatch(source, /from '\.\.\/\.\.\/i18n'|useTranslation|layouts\//)
})

test('main.tsx envolve as rotas com o boundary e instala handlers globais', () => {
  const main = readFileSync(new URL('../src/main.tsx', import.meta.url), 'utf8')
  assert.match(main, /installGlobalErrorReporting\(\)/)
  assert.match(main, /<AppErrorBoundary>[\s\S]*<BrowserRouter>[\s\S]*<App \/>[\s\S]*<\/AppErrorBoundary>/)
})

const i18nMock = { useTranslation: () => ({ t: { auth: { recaptchaLoadFailed: 'Nao foi possivel verificar', recaptchaRetry: 'Tentar novamente' } } }) }
const siteKeyEnv = '({ VITE_RECAPTCHA_V2_SITE_KEY: "site-key" })'

function formWith(RecaptchaV2, ref, onChange) {
  return React.createElement('form', null,
    React.createElement('input', { id: 'email', defaultValue: '' }),
    React.createElement(RecaptchaV2, { ref, onChange }),
  )
}

test('reCAPTCHA: script que falha ao carregar mostra mensagem e mantem o formulario utilizavel', async t => {
  delete window.grecaptcha
  const { default: RecaptchaV2 } = load('src/components/auth/RecaptchaV2.tsx', { '../../i18n': i18nMock }, siteKeyEnv)
  const originalAppend = document.head.appendChild.bind(document.head)
  t.mock.method(document.head, 'appendChild', node => {
    const appended = originalAppend(node)
    setTimeout(() => node.onerror?.(new window.Event('error')), 0)
    return appended
  })
  const tokens = []
  const ref = React.createRef()
  const { container, root } = await render(formWith(RecaptchaV2, ref, token => tokens.push(token)))
  await flush()

  assert.match(container.querySelector('[role="alert"]').textContent, /Nao foi possivel verificar/)
  const input = container.querySelector('#email')
  assert.equal(input.disabled, false)
  assert.equal(tokens.at(-1), undefined)
  assert.doesNotThrow(() => ref.current.reset())

  await act(async () => root.unmount())
})

test('reCAPTCHA: render/reset do Google lancando nao derruba a pagina', async () => {
  window.grecaptcha = {
    ready: callback => callback(),
    render: () => { throw new Error('Invalid domain for site key') },
    reset: () => { throw new Error('No reCAPTCHA clients exist.') },
  }
  const { default: RecaptchaV2 } = load('src/components/auth/RecaptchaV2.tsx', { '../../i18n': i18nMock }, siteKeyEnv)
  const ref = React.createRef()
  const { container, root } = await render(formWith(RecaptchaV2, ref, () => undefined))
  await flush()

  assert.match(container.textContent, /Nao foi possivel verificar/)
  assert.ok(container.querySelector('#email'))
  assert.doesNotThrow(() => ref.current.reset())

  await act(async () => root.unmount())
  delete window.grecaptcha
})

test('reCAPTCHA: error-callback do widget mostra mensagem e permite tentar de novo', async () => {
  let options
  let renders = 0
  window.grecaptcha = {
    ready: callback => callback(),
    render: (_target, renderOptions) => { renders += 1; options = renderOptions; return renders },
    reset: () => undefined,
  }
  const { default: RecaptchaV2 } = load('src/components/auth/RecaptchaV2.tsx', { '../../i18n': i18nMock }, siteKeyEnv)
  const tokens = []
  const { container, root } = await render(formWith(RecaptchaV2, React.createRef(), token => tokens.push(token)))
  await flush()
  assert.equal(renders, 1)

  await act(async () => options['error-callback']())
  assert.match(container.textContent, /Nao foi possivel verificar/)
  assert.equal(tokens.at(-1), undefined)

  const retry = [...container.querySelectorAll('button')].find(button => button.textContent === 'Tentar novamente')
  await act(async () => retry.click())
  await flush()
  assert.equal(renders, 2)
  assert.doesNotMatch(container.textContent, /Nao foi possivel verificar/)

  await act(async () => options.callback('fresh-token'))
  assert.equal(tokens.at(-1), 'fresh-token')

  await act(async () => root.unmount())
  delete window.grecaptcha
})

test('reporter: envia payload sanitizado, deduplica, limita por sessao e nunca lanca', async () => {
  const reporter = load('src/utils/clientErrorReporter.ts')
  reporter.resetClientErrorReporterForTests()
  window.sessionStorage.clear()
  const calls = []
  const fetchImpl = async (url, init) => { calls.push([url, JSON.parse(init.body), init]); throw new Error('offline') }

  const error = new Error('boom for player@example.com')
  error.stack = 'Error: boom\n    at https://gfroyal.com/assets/app.js?v=1&token=abc:1:2'
  reporter.reportClientError(error, 'window-error', { fetchImpl })
  reporter.reportClientError(error, 'window-error', { fetchImpl })
  await flush()

  assert.equal(calls.length, 1)
  const [url, payload, init] = calls[0]
  assert.ok(url.endsWith('/api/client-errors'))
  assert.equal(init.credentials, 'omit')
  assert.equal(payload.route, '/login')
  assert.equal(payload.hostname, 'gfroyal.com')
  assert.doesNotMatch(JSON.stringify(payload), /player@example\.com|token=abc|\?v=1|email=x/)

  for (let index = 0; index < 10; index += 1) reporter.reportClientError(new Error(`distinct ${index}`), 'boundary', { fetchImpl })
  await flush()
  assert.equal(calls.length, 5)

  assert.doesNotThrow(() => reporter.reportClientError(new Error('x'), 'boundary', { fetchImpl: () => { throw new Error('sync fail') } }))
})

test('confirmacao de email distingue codigo recusado, limite e falhas tecnicas', () => {
  const api = load('src/services/api.ts')
  const { getLocalizedVerificationError } = load('src/features/auth/registerErrors.ts', {
    '../../services/api': api,
  })
  const messages = {
    invalidOrExpiredToken: 'codigo',
    rateLimit: 'limite',
    activationFailed: 'ativacao',
    verificationFailed: 'falha',
  }
  const message = error => getLocalizedVerificationError(error, messages)
  assert.equal(message(new api.ApiError('x', 400, 'INVALID_OR_EXPIRED_TOKEN')), 'codigo')
  assert.equal(message(new api.ApiError('x', 429)), 'limite')
  assert.equal(message(new api.ApiError('x', 503, 'PASSWORD_SYNC_FAILED')), 'ativacao')
  assert.equal(message(new api.ApiError('x', 500, 'INTERNAL_SERVER_ERROR')), 'falha')
  assert.equal(message(new api.ApiTimeoutError()), 'falha')
  assert.equal(message(new TypeError('offline')), 'falha')
})
