import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const MIN_HSTS_MAX_AGE = 31536000

async function readHeaders() {
  return readFile(new URL('../public/_headers', import.meta.url), 'utf8')
}

test('artefato estatico declara headers defensivos', async () => {
  const headers = await readHeaders()
  assert.match(headers, /Content-Security-Policy:/)
  assert.match(headers, /frame-ancestors 'none'/)
  assert.match(headers, /Strict-Transport-Security: max-age=/)
  assert.match(headers, /X-Content-Type-Options: nosniff/)
  assert.match(headers, /X-Frame-Options: DENY/)
  assert.match(headers, /Referrer-Policy:/)
  assert.match(headers, /Permissions-Policy:/)
})

// Verificar so a PRESENCA do header deixava passar uma CSP degradada para
// `default-src *`. Estas asseroes travam o CONTEUDO das diretivas que importam.
test('CSP declara as diretivas restritivas, nao so o header', async () => {
  const headers = await readHeaders()
  const csp = headers.match(/Content-Security-Policy:(.*)/)?.[1]
  assert.ok(csp, 'Content-Security-Policy ausente')

  assert.match(csp, /default-src 'self'/)
  assert.match(csp, /base-uri 'self'/)
  assert.match(csp, /object-src 'none'/)
  assert.match(csp, /frame-ancestors 'none'/)
  assert.match(csp, /form-action 'self'/)
  assert.match(csp, /upgrade-insecure-requests/)

  // Nenhuma diretiva pode cair para curinga, e script-src nunca pode aceitar
  // codigo inline ou eval.
  assert.doesNotMatch(csp, /(^|[;\s])(default|script|object|frame|connect|img|style|font)-src[^;]*\*/)
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-inline'/)
  assert.doesNotMatch(csp, /script-src[^;]*'unsafe-eval'/)
})

test('HSTS tem max-age minimo de um ano, includeSubDomains e preload', async () => {
  const headers = await readHeaders()
  const maxAge = headers.match(/Strict-Transport-Security: max-age=(\d+)/)?.[1]
  assert.ok(maxAge, 'Strict-Transport-Security ausente')
  assert.ok(
    Number(maxAge) >= MIN_HSTS_MAX_AGE,
    `max-age ${maxAge} abaixo do piso de ${MIN_HSTS_MAX_AGE}`
  )
  assert.match(headers, /Strict-Transport-Security:[^\n]*includeSubDomains/)
  assert.match(headers, /Strict-Transport-Security:[^\n]*preload/)
})

test('Referrer-Policy e Permissions-Policy declaram valores restritivos', async () => {
  const headers = await readHeaders()
  assert.match(headers, /Referrer-Policy: strict-origin-when-cross-origin/)
  assert.match(headers, /Permissions-Policy:[^\n]*camera=\(\)/)
  assert.match(headers, /Permissions-Policy:[^\n]*microphone=\(\)/)
  assert.match(headers, /Permissions-Policy:[^\n]*geolocation=\(\)/)
})

test('README bloqueia start antes de backup e migrations de producao', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8')
  const backup = readme.indexOf('backup restaurável')
  const migration = readme.indexOf('npx prisma migrate deploy')
  const start = readme.indexOf('Só depois das migrations concluídas')
  assert.ok(backup >= 0 && backup < migration && migration < start)
})
