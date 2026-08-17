import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const pagePath = new URL('../src/pages/UserBattlePass.tsx', import.meta.url)
const apiTypesPath = new URL('../src/features/battle-pass/types/battlePassTypes.ts', import.meta.url)

test('Passe oculto exibe manutencao no lugar do catalogo', async () => {
  const page = await readFile(pagePath, 'utf8')
  const types = await readFile(apiTypesPath, 'utf8')

  assert.match(types, /available:\s*boolean/)
  assert.match(page, /status\?\.available === false/)
  assert.match(page, /t\.battlePass\.maintenance/)
  assert.ok(
    page.indexOf('status?.available === false') < page.indexOf('<section className="battle-pass-tabs"'),
    'a tela de manutencao deve interromper a renderizacao antes das trilhas'
  )
})
