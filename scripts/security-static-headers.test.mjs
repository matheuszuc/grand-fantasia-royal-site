import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

test('artefato estatico declara headers defensivos', async () => {
  const headers = await readFile(new URL('../public/_headers', import.meta.url), 'utf8')
  assert.match(headers, /Content-Security-Policy:/)
  assert.match(headers, /frame-ancestors 'none'/)
  assert.match(headers, /Strict-Transport-Security: max-age=/)
  assert.match(headers, /X-Content-Type-Options: nosniff/)
  assert.match(headers, /X-Frame-Options: DENY/)
  assert.match(headers, /Referrer-Policy:/)
  assert.match(headers, /Permissions-Policy:/)
})

test('README bloqueia start antes de backup e migrations de producao', async () => {
  const readme = await readFile(new URL('../README.md', import.meta.url), 'utf8')
  const backup = readme.indexOf('backup restaurável')
  const migration = readme.indexOf('npx prisma migrate deploy')
  const start = readme.indexOf('Só depois das migrations concluídas')
  assert.ok(backup >= 0 && backup < migration && migration < start)
})
