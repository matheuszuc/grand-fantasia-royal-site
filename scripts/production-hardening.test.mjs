import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('frontend aplica timeout padrao e mantem overrides longos explicitos', async () => {
  const api = await readFile(new URL('../src/services/api.ts', import.meta.url), 'utf8')
  const store = await readFile(new URL('../src/features/store/services/storeApi.ts', import.meta.url), 'utf8')
  const battlePass = await readFile(new URL('../src/features/battle-pass/battlePassApi.ts', import.meta.url), 'utf8')
  assert.match(api, /DEFAULT_API_TIMEOUT_MS = 20_000/)
  assert.match(api, /timeoutMs \?\? DEFAULT_API_TIMEOUT_MS/)
  assert.match(store, /timeoutMs: CREATE_ORDER_TIMEOUT_MS/)
  assert.match(battlePass, /timeoutMs: CREATE_PREMIUM_ORDER_TIMEOUT_MS/)
})

test('CSP nao permite connect-src https generico nem CDN do Boxicons', async () => {
  const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8')
  const html = await readFile(new URL('../index.html', import.meta.url), 'utf8')
  assert.doesNotMatch(headers, /connect-src[^;]*\shttps:(?:\s|;)/)
  assert.doesNotMatch(headers, /unpkg\.com/)
  assert.doesNotMatch(html, /unpkg\.com/)
})

test('backend de producao exige HOST explicito e usa loopback como fallback seguro', async () => {
  const env = await readFile(new URL('../backend/src/config/env.ts', import.meta.url), 'utf8')
  assert.match(env, /serverHost = env\.HOST \?\? "127\.0\.0\.1"/)
  assert.match(env, /productionErrors\.push\("HOST is required in production"\)/)
})
