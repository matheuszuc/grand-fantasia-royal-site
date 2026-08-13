import assert from 'node:assert/strict'
import test from 'node:test'

import { withOptionalItem } from '../src/utils/navItems.ts'

test('item "Escala" nao aparece no menu quando REWARD_SCALE_ENABLED=false', () => {
  const rewardsItem = { label: 'Escala de Recompensas', to: '/painel/recompensas' }
  const navItems = [
    { label: 'Painel', to: '/painel' },
    { label: 'Loja de Royal Coin', to: '/painel/loja' },
    ...withOptionalItem(false, rewardsItem),
    { label: 'Wiki Royal', to: '/wiki' },
  ]

  assert.equal(navItems.some((item) => item.label === 'Escala de Recompensas'), false)
  assert.equal(navItems.length, 3)
})

test('item "Escala" aparece no menu quando a flag esta habilitada', () => {
  const rewardsItem = { label: 'Escala de Recompensas', to: '/painel/recompensas' }
  const navItems = [
    { label: 'Painel', to: '/painel' },
    { label: 'Loja de Royal Coin', to: '/painel/loja' },
    ...withOptionalItem(true, rewardsItem),
    { label: 'Wiki Royal', to: '/wiki' },
  ]

  assert.equal(navItems.some((item) => item.label === 'Escala de Recompensas'), true)
  assert.equal(navItems.length, 4)
})
