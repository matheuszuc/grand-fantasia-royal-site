import assert from 'node:assert/strict'
import test from 'node:test'

import { describeStorePackageAmount } from '../src/data/storePackages.ts'

test('pacote sem bonus exibe apenas o total, sem mencionar "+ 0 Bonus"', () => {
  const result = describeStorePackageAmount(1000, 0, 'Bonus')

  assert.equal(result.hasBonus, false)
  assert.equal(result.text, '1.000 Royal Coin')
})

test('pacote com bonus exibe base e bonus separados', () => {
  const result = describeStorePackageAmount(44000, 4000, 'Bonus')

  assert.equal(result.hasBonus, true)
  assert.equal(result.baseText, '40.000 Royal Coin')
  assert.equal(result.bonusText, '+ 4.000 Bonus')
})
