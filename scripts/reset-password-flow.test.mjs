import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

test('reset page blocks double submit and cannot resubmit after success', async () => {
  const page = await read('src/pages/ResetPassword.tsx')
  assert.match(page, /disabled=\{!token \|\| isSubmitting\}/)
  assert.match(page, /isLoading=\{isSubmitting\}/)
  assert.match(page, /if \(submittingRef\.current \|\| isLocked\) return/)
  // After success (or an already-used link) the form is replaced, not just disabled.
  assert.match(page, /\{isLocked \? \([\s\S]*t\.resetPassword\.success[\s\S]*\) : \(\s*<form/)
  assert.match(page, /navigate\('\/login', \{ replace: true \}\), RESET_SUCCESS_REDIRECT_MS/)
  assert.match(page, /t\.resetPassword\.goToLogin/)
})

test('reset page maps each token failure to its own message', async () => {
  const page = await read('src/pages/ResetPassword.tsx')
  assert.match(page, /'PASSWORD_RESET_TOKEN_ALREADY_USED'\) return t\.resetPassword\.alreadyUsed/)
  assert.match(page, /'PASSWORD_RESET_TOKEN_EXPIRED'\) return t\.resetPassword\.expired/)
  assert.match(page, /'INVALID_OR_EXPIRED_TOKEN'\) return t\.resetPassword\.invalidToken/)
})

test('reset password copy exists in all four locales', async () => {
  for (const locale of ['pt-BR', 'en-US', 'es', 'fr']) {
    const source = await read(`src/i18n/locales/${locale}.ts`)
    const block = source.slice(source.search(/\n  resetPassword: \{\r?\n    title: '/))
    for (const key of ['invalidToken', 'expired', 'alreadyUsed', 'success', 'goToLogin', 'redirecting', 'requestNewLink']) {
      assert.match(block.slice(0, 3000), new RegExp(`\n    ${key}: '[^']+'`), `${locale}.${key}`)
    }
  }
  const pt = await read('src/i18n/locales/pt-BR.ts')
  assert.match(pt, /success: 'Senha alterada com sucesso\. Use a nova senha no site e no jogo\.'/)
})
