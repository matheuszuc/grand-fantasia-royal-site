import assert from 'node:assert/strict'
import { readFileSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'
import { canOpenPixCharge } from '../src/features/store/services/pixChargeVisibility.ts'

const root = process.cwd()
const source = path => readFileSync(join(root, path), 'utf8')

test('a migração de auditoria segue a compra manual na ordem de deploy', () => {
  assert.ok(existsSync(join(root, 'backend/prisma/migrations/20260927020000_manual_external_reward_purchase/migration.sql')))
  assert.ok(existsSync(join(root, 'backend/prisma/migrations/20260927030000_manual_recharge_audit/migration.sql')))
  assert.equal(existsSync(join(root, 'backend/prisma/migrations/20260927000000_manual_recharge_audit')), false)
})

test('auditoria usa deliveredAt apenas para entrega confirmada e aceita ausência do horário', () => {
  const page = source('src/pages/AdminManualRewardPurchase.tsx')
  assert.match(page, /audit\.status === 'delivered' && !audit\.deliveredAt/)
  assert.match(page, /audit\.status === 'delivered' \? audit\.deliveredAt! : audit\.createdAt/)
  assert.match(page, /selectedAudit\.status === 'delivered' && !selectedAudit\.deliveredAt/)
  assert.match(page, /selectedAudit\.status === 'delivered' \? selectedAudit\.deliveredAt! : selectedAudit\.createdAt/)
})

test('cobranças têm textos completos nos quatro idiomas e estados explícitos', () => {
  for (const language of ['pt-BR', 'en-US', 'es', 'fr']) {
    const locale = source(`src/i18n/locales/${language}.ts`)
    for (const key of ['title', 'subtitle', 'loading', 'loadError', 'empty', 'retry', 'openPix', 'statuses']) {
      assert.match(locale, new RegExp(`\\b${key}:`), `${language}: ${key}`)
    }
  }
  const page = source('src/pages/UserCharges.tsx')
  assert.match(page, /loading && <p role="status">/)
  assert.match(page, /!loading && error/)
  assert.match(page, /!loading && !error && orders\.length === 0/)
  assert.match(page, /!loading && !error && orders\.length > 0/)
  assert.match(page, /Intl\.NumberFormat\(locale, \{ style: 'currency', currency \}\)/)
  assert.match(page, /toLocaleString\(locale\)/)
  assert.match(source('src/layouts/AuthenticatedLayout.tsx'), /t\.panel\.nav\.charges/)
})

test('Abrir Pix aparece apenas para cobrança Woovi pendente', () => {
  assert.equal(canOpenPixCharge('pending_payment', 'woovi'), true)
  assert.equal(canOpenPixCharge('paid', 'woovi'), false)
  assert.equal(canOpenPixCharge('expired', 'woovi'), false)
  assert.equal(canOpenPixCharge('pending_payment', 'outro'), false)
  assert.match(source('src/pages/UserCharges.tsx'), /canOpenPixCharge\(order\.status, order\.paymentProvider\)/)
})

test('aviso de cobrança reutilizada usa i18n e não cria div quando false', () => {
  const page = source('src/pages/UserStore.tsx')
  assert.doesNotMatch(page, /Você já possui uma cobrança Pix ativa/)
  assert.match(page, /order\.reusedExistingCharge === true && <div[^>]*>\{t\.store\.reusedExistingCharge\}<\/div>/)
  for (const language of ['pt-BR', 'en-US', 'es', 'fr']) {
    assert.match(source(`src/i18n/locales/${language}.ts`), /reusedExistingCharge: '.+'/)
  }
})
