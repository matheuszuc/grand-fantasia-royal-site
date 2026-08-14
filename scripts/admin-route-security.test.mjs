import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const header = await readFile(new URL('../src/components/layout/Header.tsx', import.meta.url), 'utf8')
const adminRoute = await readFile(new URL('../src/routes/AdminRoute.tsx', import.meta.url), 'utf8')

test('dropdown do usuario nunca oferece atalho para o painel Admin', () => {
  assert.doesNotMatch(header, /to=["']\/admin["']/)
  assert.doesNotMatch(header, /role\s*===\s*["']ADMIN["']/)
})

test('rota administrativa revalida o acesso no backend sem confiar no role local', () => {
  assert.match(adminRoute, /adminApi\.me\(\)/)
  assert.match(adminRoute, /\[location\.pathname\]/)
  assert.doesNotMatch(adminRoute, /user\?\.role/)
  assert.doesNotMatch(adminRoute, /useAuth/)
})
