import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')

function functionBody(source, start, end) {
  const from = source.indexOf(start)
  const to = source.indexOf(end, from)
  assert.notEqual(from, -1, `${start} not found`)
  assert.notEqual(to, -1, `${end} not found`)
  return source.slice(from, to)
}

test('reCAPTCHA is never executed while register or login pages load', async () => {
  const [register, login] = await Promise.all([
    read('src/pages/Register.tsx'),
    read('src/pages/Login.tsx'),
  ])
  assert.doesNotMatch(register, /useEffect[\s\S]*executeRecaptcha/)
  const loginEffects = [...login.matchAll(/useEffect\(\(\) => \{([\s\S]*?)\n  \}, \[/g)]
  for (const effect of loginEffects) assert.doesNotMatch(effect[1], /executeRecaptcha/)
})

test('register obtains a request-local token immediately before each POST', async () => {
  const source = await read('src/pages/Register.tsx')
  const body = functionBody(source, 'async function runRegister', 'async function onSubmit')
  const executeAt = body.indexOf("executeRecaptcha('register')")
  const postAt = body.indexOf('registerAccount({ ...values, recaptchaToken })')
  assert.ok(executeAt >= 0 && postAt > executeAt)
  assert.match(body, /let recaptchaToken: string \| undefined/)
  assert.doesNotMatch(source, /useState<[^>]*>\([^)]*recaptchaToken/i)
  assert.doesNotMatch(source, /useRef<[^>]*>\([^)]*recaptchaToken/i)
})

test('login uses action login and posts only after a fresh execute', async () => {
  const source = await read('src/pages/Login.tsx')
  const body = functionBody(source, 'async function runLogin', 'async function onSubmit')
  const executeAt = body.indexOf("executeRecaptcha('login')")
  const postAt = body.indexOf('login({ ...values, recaptchaToken })')
  assert.ok(executeAt >= 0 && postAt > executeAt)
  assert.match(body, /let recaptchaToken: string \| undefined/)
})

test('double clicks are synchronously locked and execution failure cannot send a POST', async () => {
  for (const path of ['src/pages/Register.tsx', 'src/pages/Login.tsx']) {
    const source = await read(path)
    assert.match(source, /if \(submissionInFlightRef\.current\) return/)
    assert.match(source, /submissionInFlightRef\.current = true/)
    assert.match(source, /finally \{[\s\S]*submissionInFlightRef\.current = false/)
    assert.match(source, /catch \{[\s\S]*RECAPTCHA_EXECUTION_FAILED[\s\S]*return/)
  }
})

test('only the script loader is shared; reCAPTCHA tokens are never cached', async () => {
  const helper = await read('src/components/auth/recaptchaV3.ts')
  assert.match(helper, /let recaptchaScriptPromise/)
  assert.doesNotMatch(helper, /tokenPromise|cachedToken|recaptchaToken\s*=/i)
  assert.match(helper, /return grecaptcha\.execute\(SITE_KEY, \{ action \}\)/)
})
