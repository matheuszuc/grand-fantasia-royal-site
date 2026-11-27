import assert from 'node:assert/strict'
import test from 'node:test'

const { handlePreloadError, PRELOAD_RELOAD_KEY } = await import('../src/utils/stalePreloadReload.ts')

function setup(start = 1_000_000) {
  const store = new Map()
  let now = start
  let reloads = 0
  const deps = {
    storage: () => ({ getItem: (k) => store.get(k) ?? null, setItem: (k, v) => { store.set(k, v) } }),
    reload: () => { reloads += 1 },
    now: () => now,
  }
  const event = () => { const e = { prevented: false, preventDefault() { e.prevented = true } }; return e }
  return { store, deps, event, advance: (ms) => { now += ms }, reloads: () => reloads }
}

test('primeira falha de preload recarrega a pagina uma vez', () => {
  const s = setup()
  const e = s.event()
  assert.equal(handlePreloadError(e, s.deps), true)
  assert.equal(e.prevented, true)
  assert.equal(s.reloads(), 1)
  assert.equal(s.store.get(PRELOAD_RELOAD_KEY), '1000000')
})

test('segunda falha em menos de 60s nao recarrega e deixa o erro seguir', () => {
  const s = setup()
  handlePreloadError(s.event(), s.deps)
  s.advance(30_000)
  const e = s.event()
  assert.equal(handlePreloadError(e, s.deps), false)
  assert.equal(e.prevented, false)
  assert.equal(s.reloads(), 1)
})

test('falha depois de 60s pode recarregar de novo', () => {
  const s = setup()
  handlePreloadError(s.event(), s.deps)
  s.advance(60_000)
  assert.equal(handlePreloadError(s.event(), s.deps), true)
  assert.equal(s.reloads(), 2)
})

test('sessionStorage indisponivel nao recarrega', () => {
  const s = setup()
  const e = s.event()
  assert.equal(handlePreloadError(e, { ...s.deps, storage: () => { throw new Error('blocked') } }), false)
  assert.equal(e.prevented, false)
  assert.equal(s.reloads(), 0)
})

test('main.tsx instala o handler global', async () => {
  const { readFile } = await import('node:fs/promises')
  const main = await readFile(new URL('../src/main.tsx', import.meta.url), 'utf8')
  assert.match(main, /installStalePreloadReload\(\)/)
})
