import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

test('registration and verification errors are selected by code, never backend message', async () => {
  const [mapping, register, verify] = await Promise.all([
    read('src/features/auth/registerErrors.ts'),
    read('src/pages/Register.tsx'),
    read('src/pages/VerifyEmail.tsx'),
  ])
  for (const code of [
    'EMAIL_ALREADY_EXISTS', 'GAME_LOGIN_PENDING', 'GAME_LOGIN_LINKED',
    'PENDING_VERIFICATION', 'PENDING_WITHOUT_VALID_TOKEN',
    'EMAIL_DELIVERY_FAILED_AFTER_CREATE', 'INVALID_OR_EXPIRED_TOKEN', 'RATE_LIMITED',
  ]) assert.match(mapping, new RegExp(`${code}:`))
  assert.match(register, /getLocalizedRegisterError\(error, t\.register\.errors\)/)
  assert.match(verify, /getLocalizedVerificationError\(error, t\.register\.errors\)/)
  assert.doesNotMatch(register, /getApiErrorMessage/)
  assert.doesNotMatch(verify, /set(?:Error)?Message\(result\.message\)/)
})

test('PT, EN, FR and ES contain pending, fallback and resend copy', async () => {
  const locales = ['pt-BR.ts', 'en-US.ts', 'fr.ts', 'es.ts']
  for (const locale of locales) {
    const source = await read(`src/i18n/locales/${locale}`)
    for (const key of [
      'generic', 'emailAlreadyExists', 'gameLoginPending', 'gameLoginLinked',
      'pendingVerification', 'invalidData', 'recaptcha', 'emailDeliveryFailed',
      'verificationRequired', 'unknown', 'resendCode', 'pendingTitle', 'pendingDescription',
      'recaptchaExecutionFailed', 'recaptchaUnavailable', 'recaptchaExpired',
    ]) assert.match(source, new RegExp(`${key}:`), `${locale} is missing ${key}`)
  }
  const french = await read('src/i18n/locales/fr.ts')
  assert.match(french, /Votre compte a déjà été créé/)
  assert.doesNotMatch(french.match(/pendingDescription:.*$/m)?.[0] ?? '', /Sua conta/)
})

test('pending registration response navigates to verification with resend cooldown', async () => {
  const register = await read('src/pages/Register.tsx')
  assert.match(register, /isPendingVerification\(outcome\)/)
  assert.match(register, /pendingRegistration: true/)
  assert.match(register, /retryAfterSeconds: outcome\.retryAfterSeconds/)
})

test('verification page offers a generic resume-registration path', async () => {
  const verify = await read('src/pages/VerifyEmail.tsx')
  assert.match(verify, /to="\/register"/)
  assert.match(verify, /t\.verifyEmail\.resumeHint/)
  for (const locale of ['pt-BR.ts', 'en-US.ts', 'fr.ts', 'es.ts']) {
    const source = await read(`src/i18n/locales/${locale}`)
    for (const key of ['resumeHint', 'resumeRegistration']) assert.match(source, new RegExp(`${key}:`), `${locale} is missing ${key}`)
    assert.doesNotMatch(source.match(/resumeHint:.*$/m)?.[0] ?? '', /encontramos|we found|encontramos tu|nous avons trouvé/i)
  }
})
