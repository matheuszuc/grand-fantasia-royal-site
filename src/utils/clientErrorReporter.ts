// Reporte best-effort de erros do navegador para POST /api/client-errors.
// Nunca lanca, nunca bloqueia a UI e nunca envia dados de formulario, query
// string, cookies ou tokens: so mensagem/stack sanitizados e contexto tecnico.

const DEFAULT_API_URL = 'http://localhost:3333'
const MAX_REPORTS_PER_SESSION = 5
const SESSION_KEY = 'gfr_client_error_reports'
const MAX_MESSAGE = 500
const MAX_STACK = 4000

export type ClientErrorSource = 'boundary' | 'window-error' | 'unhandled-rejection'

type ReportOptions = {
  fetchImpl?: typeof fetch
}

const sentKeys = new Set<string>()
let sentCount = 0

function apiBaseUrl() {
  try {
    return String(import.meta.env.VITE_API_URL ?? DEFAULT_API_URL).replace(/\/+$/, '')
  } catch {
    return DEFAULT_API_URL
  }
}

function buildVersion() {
  try {
    return typeof __BUILD_VERSION__ === 'string' ? __BUILD_VERSION__ : undefined
  } catch {
    return undefined
  }
}

// Remove query strings/fragments de URLs, e-mails e sequencias com cara de token.
export function scrubText(value: string, maxLength: number) {
  return value
    .replace(/(https?:\/\/[^\s?#)'"]*)[?#][^\s)'"]*/gi, '$1')
    .replace(/[^\s@'"<>()]+@[^\s@'"<>()]+\.[^\s@'"<>()]+/g, '[email]')
    .replace(/\b(bearer|token|password|senha|secret|cookie|authorization)(["']?\s*[:=]\s*)\S+/gi, '$1$2[redacted]')
    .replace(/\beyJ[\w-]+\.[\w-]+\.[\w-]+/g, '[token]')
    .replace(/\b[A-Za-z0-9_-]{32,}\b/g, '[token]')
    .slice(0, maxLength)
}

function readSessionCount() {
  try {
    return Number(window.sessionStorage.getItem(SESSION_KEY)) || 0
  } catch {
    return 0
  }
}

function writeSessionCount(value: number) {
  try {
    window.sessionStorage.setItem(SESSION_KEY, String(value))
  } catch {
    // ignore
  }
}

function describe(error: unknown) {
  if (error instanceof Error) {
    return { message: `${error.name}: ${error.message}`, stack: error.stack ?? '' }
  }
  if (typeof error === 'string') return { message: error, stack: '' }
  return { message: 'Non-Error value thrown', stack: '' }
}

export function reportClientError(error: unknown, source: ClientErrorSource, options: ReportOptions = {}) {
  try {
    const { message, stack } = describe(error)
    const safeMessage = scrubText(message, MAX_MESSAGE)
    const safeStack = scrubText(stack, MAX_STACK)
    const key = `${safeMessage}|${safeStack.split('\n').slice(0, 2).join('|')}`

    if (sentKeys.has(key)) return
    const total = Math.max(sentCount, readSessionCount())
    if (total >= MAX_REPORTS_PER_SESSION) return
    sentKeys.add(key)
    sentCount = total + 1
    writeSessionCount(sentCount)

    const payload = {
      message: safeMessage,
      stack: safeStack || undefined,
      source,
      route: scrubText(window.location.pathname, 200),
      userAgent: navigator.userAgent.slice(0, 300),
      language: (navigator.language || '').slice(0, 20),
      hostname: window.location.hostname.slice(0, 100),
      timestamp: new Date().toISOString(),
      buildVersion: buildVersion(),
    }

    const send = options.fetchImpl ?? window.fetch.bind(window)
    void send(`${apiBaseUrl()}/api/client-errors`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(payload),
      credentials: 'omit',
      keepalive: true,
    }).catch(() => undefined)
  } catch {
    // Reporte e best-effort: nunca propaga falhas.
  }
}

let installed = false

export function installGlobalErrorReporting() {
  if (installed || typeof window === 'undefined') return
  installed = true
  window.addEventListener('error', (event) => {
    // Falhas de carga de <script>/<img> chegam sem `error`; ignoramos o ruido.
    if (event.error || event.message) reportClientError(event.error ?? event.message, 'window-error')
  })
  window.addEventListener('unhandledrejection', (event) => {
    reportClientError(event.reason, 'unhandled-rejection')
  })
}

export function resetClientErrorReporterForTests() {
  sentKeys.clear()
  sentCount = 0
}
