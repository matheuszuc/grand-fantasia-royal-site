import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')
const regexFrom = (source) => {
  const match = source.match(/export const PASSWORD_REGEX = \/(.+)\/;?\r?\n/)
  assert.ok(match, 'PASSWORD_REGEX not found')
  return match[1]
}

test('frontend password regex mirrors the backend policy', async () => {
  const [front, back] = await Promise.all([
    read('src/features/auth/schemas/passwordPolicy.ts'),
    read('backend/src/modules/security/password-policy.ts'),
  ])
  assert.equal(regexFrom(front), regexFrom(back))
  const regex = new RegExp(regexFrom(front))
  for (const ok of ['abcd1234', 'Senha123', 'senha@123', 'Sen!ha@2026']) assert.ok(regex.test(ok), ok)
  for (const bad of ['abcdefgh', '12345678', 'abc123', 'a1'.repeat(10) + 'x']) assert.ok(!regex.test(bad), bad)
})

test('password requirements have no fixed symbol hint; invalid symbols get a warning', async () => {
  for (const locale of ['pt-BR', 'en-US', 'es', 'fr']) {
    const source = await read(`src/i18n/locales/${locale}.ts`)
    assert.match(source, /passwordRuleMin: '[^']*8[^']*20/, locale)
    assert.match(source, /passwordRuleLetter: '/, locale)
    assert.match(source, /passwordInvalidSymbol: '[^']*@[^']*!/, locale)
    assert.doesNotMatch(source, /passwordRuleSpecial|passwordRuleUpper|passwordRuleLower/, locale)
  }
  for (const page of ['src/pages/Register.tsx', 'src/pages/ResetPassword.tsx']) {
    const source = await read(page)
    assert.doesNotMatch(source, /passwordRuleSpecial/, page)
    assert.match(source, /invalidSymbolMessage=\{passwordStatus\.invalidSymbol \? t\.auth\.passwordInvalidSymbol : undefined\}/, page)
  }
})
