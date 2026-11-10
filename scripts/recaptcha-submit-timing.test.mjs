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

test('register and login require the v2 checkbox token before posting', async () => {
  for (const [path, start, post] of [
    ['src/pages/Register.tsx', 'async function runRegister', 'registerAccount({ ...values, recaptchaToken }, lang)'],
    ['src/pages/Login.tsx', 'async function runLogin', 'login({ ...values, recaptchaToken })'],
  ]) {
    const source = await read(path)
    const body = functionBody(source, start, 'async function onSubmit')
    const guard = body.indexOf('if (isRecaptchaV2Required() && !recaptchaToken)')
    const postAt = body.indexOf(post)
    assert.ok(guard >= 0 && postAt > guard)
    assert.match(body.slice(guard, postAt), /RECAPTCHA_EXECUTION_FAILED[\s\S]*return/)
    assert.match(source, /onChange=\{setRecaptchaToken\}/)
  }
})

test('failed submissions reset the v2 widget before another attempt', async () => {
  for (const path of ['src/pages/Register.tsx', 'src/pages/Login.tsx']) {
    const source = await read(path)
    assert.match(source, /catch \(error\) \{[\s\S]*recaptchaRef\.current\?\.reset\(\)/)
  }
})

test('double clicks are synchronously locked until the request finishes', async () => {
  for (const path of ['src/pages/Register.tsx', 'src/pages/Login.tsx']) {
    const source = await read(path)
    assert.match(source, /if \(submissionInFlightRef\.current\) return/)
    assert.match(source, /submissionInFlightRef\.current = true/)
    assert.match(source, /finally \{[\s\S]*submissionInFlightRef\.current = false/)
  }
})

test('v2 expiration, errors and explicit reset clear the submitted token', async () => {
  const widget = await read('src/components/auth/RecaptchaV2.tsx')
  assert.match(widget, /'expired-callback': \(\) => onChange\(undefined\)/)
  assert.match(widget, /'error-callback': \(\) => fail\(\)/)
  assert.match(functionBody(widget, 'const fail = useCallback', 'useImperativeHandle'), /onChangeRef\.current\(undefined\)/)
  const reset = functionBody(widget, 'reset: () => {', 'useEffect(() => {')
  assert.match(reset, /onChange\(undefined\)/)
  assert.doesNotMatch(widget, /cachedToken|tokenPromise/)
})
