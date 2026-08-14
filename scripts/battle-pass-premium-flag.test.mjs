import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const page = await readFile(new URL('../src/pages/UserBattlePass.tsx', import.meta.url), 'utf8')
const typeContract = await readFile(
  new URL('../src/features/battle-pass/types/battlePassTypes.ts', import.meta.url),
  'utf8',
)

test('UI Premium fica oculta sem flag e continua visivel para entitlement ativo', () => {
  assert.match(typeContract, /premiumPurchaseEnabled: boolean/)
  assert.match(page, /status\?\.premiumActive \|\| status\?\.premiumPurchaseEnabled/)
  assert.match(page, /status && premiumVisible && !status\.premiumActive/)
  assert.match(page, /premiumVisible \? \['premium'\] : \[\]/)
})
