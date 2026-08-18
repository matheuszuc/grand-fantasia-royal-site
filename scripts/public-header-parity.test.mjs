import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

const [header, routes] = await Promise.all([
  read('../src/components/layout/Header.tsx'),
  read('../src/routes/AppRoutes.tsx'),
])

test('todas as páginas públicas usam o mesmo Header completo', () => {
  for (const label of ['Loja', 'Escala', 'Wiki Royal']) assert.match(header, new RegExp(`label: '${label}'`))
  assert.match(header, /t\.nav\.hallOfFame/)
  assert.match(header, /t\.nav\.download/)
  assert.match(header, /t\.home\.newsTitle/)
  assert.match(header, /t\.home\.videosTitle/)
  assert.match(header, /<LanguageSwitcher/)
  assert.doesNotMatch(header, /supportDiscordUrl|gfr-header-link|gfr-mobile/)
  assert.match(routes, /<Header\s*\/>\s*<Routes>/)
  for (const path of ['/', '/hall-da-fama', '/download', '/loja', '/escala', '/wiki', '/#noticias', '/#videos']) {
    assert.match(path.startsWith('/#') ? header : routes, new RegExp(path.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
  }
})
