import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const page = await readFile(new URL('../src/pages/UserBattlePass.tsx', import.meta.url), 'utf8')
const api = await readFile(new URL('../src/features/battle-pass/battlePassApi.ts', import.meta.url), 'utf8')
const types = await readFile(
  new URL('../src/features/battle-pass/types/battlePassTypes.ts', import.meta.url),
  'utf8',
)
const locales = await Promise.all(
  ['pt-BR', 'en-US', 'es', 'fr'].map(async (name) => [
    name,
    await readFile(new URL(`../src/i18n/locales/${name}.ts`, import.meta.url), 'utf8'),
  ]),
)

const premiumPurchaseKeys = [
  'premiumPriceLabel',
  'buyPremium',
  'premiumResumePayment',
  'premiumPendingPayment',
  'premiumPaymentHeld',
  'premiumPaymentCheckUnavailable',
  'premiumProcessing',
]

test('preco do Premium aparece no banner antes de gerar o Pix, vindo do backend', () => {
  assert.match(types, /premiumPrice\?: \{ amountCents: number; currency: string \}/)
  assert.match(page, /formatCurrencyFromCents\(status\.premiumPrice\.amountCents, status\.premiumPrice\.currency\)/)
  const bannerStart = page.indexOf('battle-pass-premium-banner')
  const priceIndex = page.indexOf('battle-pass-premium-price', bannerStart)
  const buttonIndex = page.indexOf('<button', bannerStart)
  assert.ok(priceIndex > bannerStart && priceIndex < buttonIndex, 'preco renderizado dentro do banner, antes do botao')
  // Nenhum preco fixo no frontend que possa divergir do backend.
  assert.doesNotMatch(page, /5000|50,00/)
})

test('compra Premium nunca envia valor ao backend', () => {
  const createFn = api.slice(api.indexOf('export function createBattlePassPremiumOrder'))
  assert.match(createFn, /body: \{\}/)
  assert.doesNotMatch(createFn.slice(0, createFn.indexOf('\n}\n')), /amount/i)
})

test('Pix pendente e recuperado ao voltar a pagina e reaberto sem nova cobranca', () => {
  assert.match(api, /\/api\/battle-pass\/premium\/order\/pending/)
  assert.match(page, /getBattlePassPendingPremiumOrder\(\)/)
  assert.match(page, /if \(pendingPremiumOrder\) \{\s*setPremiumOrder\(pendingPremiumOrder\)\s*return/)
  assert.match(page, /t\.battlePass\.premiumResumePayment/)
})

test('interface trata Pix pendente, pagamento retido, processamento e falha temporaria', () => {
  assert.match(page, /BATTLE_PASS_PREMIUM_PAYMENT_HELD/)
  assert.match(page, /BATTLE_PASS_PREMIUM_PAYMENT_CHECK_UNAVAILABLE/)
  assert.match(page, /premiumPurchaseState === 'held'/)
  assert.match(page, /t\.battlePass\.premiumProcessing/)
  assert.match(page, /t\.battlePass\.premiumActive/)
})

test('textos da compra Premium existem em PT/EN/FR/ES', () => {
  for (const [name, source] of locales) {
    for (const key of premiumPurchaseKeys) {
      assert.match(source, new RegExp(`\\b${key}: '`), `${name} sem ${key}`)
    }
  }
})
