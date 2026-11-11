import assert from 'node:assert/strict'
import { readdirSync, readFileSync, statSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8')

// Transpila um modulo TS sem dependencias e devolve os exports.
function load(path, env = {}) {
  const source = read(path).replaceAll('import.meta.env', JSON.stringify(env))
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS } }).outputText
  const exports = {}
  new Function('require', 'exports', js)(() => ({}), exports)
  return exports
}

const season = load('src/config/season.ts')
const routes = load('src/components/seasonal/seasonalRoutes.ts')
const day = (iso) => new Date(`${iso}T12:00:00`)

test('o tema de Natal liga sozinho de 1/nov a 6/jan e desliga fora disso', () => {
  for (const date of ['2026-11-01', '2026-11-11', '2026-12-25', '2026-12-31', '2027-01-01', '2027-01-06']) {
    assert.equal(season.resolveSeason(day(date), undefined), 'christmas', date)
  }
  for (const date of ['2026-10-31', '2027-01-07', '2027-03-15', '2027-07-01']) {
    assert.equal(season.resolveSeason(day(date), undefined), null, date)
  }
})

test('VITE_SEASONAL_THEME forca o tema ligado ou desligado em qualquer data', () => {
  assert.equal(season.resolveSeason(day('2027-07-01'), 'christmas'), 'christmas')
  assert.equal(season.resolveSeason(day('2027-07-01'), ' Christmas '), 'christmas')
  assert.equal(season.resolveSeason(day('2026-12-24'), 'off'), null)
  assert.equal(season.resolveSeason(day('2026-12-24'), 'none'), null)
  assert.equal(season.resolveSeason(day('2026-12-24'), ''), 'christmas')
})

test('a contagem regressiva vai ate o dia 25 e depois para', () => {
  assert.equal(season.daysUntilChristmas(day('2026-11-11')), 44)
  assert.equal(season.daysUntilChristmas(day('2026-12-24')), 1)
  assert.equal(season.daysUntilChristmas(day('2026-12-25')), 0)
  assert.equal(season.daysUntilChristmas(day('2026-12-26')), null)
  // Em janeiro nao conta para o Natal do ano seguinte.
  assert.equal(season.daysUntilChristmas(day('2027-01-03')), null)
})

test('a gestao nao recebe neve nem festao e o painel recebe neve mais leve', () => {
  for (const path of ['/admin', '/admin/users', '/gestao/recarga-manual']) {
    assert.equal(routes.isAdminPath(path), true, path)
    assert.equal(routes.snowDensityFor(path), 0, path)
  }
  assert.equal(routes.isAdminPath('/administrador-falso'), false)
  assert.equal(routes.snowDensityFor('/painel'), 0.35)
  assert.equal(routes.snowDensityFor('/painel/loja'), 0.35)
  assert.equal(routes.snowDensityFor('/'), 1)
  assert.equal(routes.snowDensityFor('/loja'), 1)
})

test('todo tom --tone-* usado no site tem valor padrao e valor de Natal', () => {
  const declared = (css) => new Set([...css.matchAll(/--tone-([a-z0-9-]+)\s*:/g)].map((m) => m[1]))
  const defaults = declared(read('src/styles/tokens.css'))
  const christmas = declared(read('src/styles/seasons/christmas.css'))
  assert.deepEqual([...defaults].filter((name) => !christmas.has(name)), [], 'tom sem valor de Natal: o roxo vazaria no tema')
  assert.deepEqual([...christmas].filter((name) => !defaults.has(name)), [], 'tom de Natal sem valor padrao')

  const used = new Set()
  const walk = (dir) => {
    for (const entry of readdirSync(new URL(`../${dir}`, import.meta.url))) {
      const path = `${dir}/${entry}`
      if (statSync(new URL(`../${path}`, import.meta.url)).isDirectory()) walk(path)
      else if (/\.(css|tsx?)$/.test(entry)) {
        const code = read(path).replace(/\/\*[\s\S]*?\*\//g, '')
        for (const m of code.matchAll(/var\(--tone-([a-z0-9-]+)\)/g)) used.add(m[1])
      }
    }
  }
  walk('src')
  assert.deepEqual([...used].filter((name) => !defaults.has(name)), [], 'tom usado sem declaracao em tokens.css')
})

test('as regras de Natal so valem com data-season ligado', () => {
  const css = read('src/styles/seasons/christmas.css')
  // Remove comentarios, @keyframes e @media; sobram os seletores de cada bloco.
  const body = css.replace(/\/\*[\s\S]*?\*\//g, '').replace(/@keyframes[^{]+\{(?:[^{}]*\{[^{}]*\})*[^{}]*\}/g, '')
  const selectors = [...body.matchAll(/([^{}]+)\{[^{}]*\}/g)].map((m) => m[1].trim()).filter((s) => s && !s.startsWith('@'))
  // Classes so dos componentes de temporada podem ficar fora do escopo (nao existem fora do Natal).
  const seasonalOnly = /^\.gfr-(snowfall|garland|countdown)/
  const leaking = selectors
    .flatMap((group) => group.split(','))
    .map((s) => s.trim())
    .filter((s) => !s.startsWith(":root[data-season='christmas']") && !seasonalOnly.test(s))
  assert.deepEqual(leaking, [])
})
