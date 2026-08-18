import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const read = (path) => readFile(new URL(path, import.meta.url), 'utf8')

const [header, publicLayout, landing, wiki, wikiItem] = await Promise.all([
  read('../src/components/layout/Header.tsx'),
  read('../src/components/layout/PublicLayout.tsx'),
  read('../src/pages/LandingPage.tsx'),
  read('../src/pages/WikiRoyal.tsx'),
  read('../src/pages/WikiRoyalItem.tsx'),
])

test('todas as páginas públicas usam o mesmo Header completo', () => {
  for (const label of ['Loja', 'Escala', 'Wiki Royal']) assert.match(header, new RegExp(`label: '${label}'`))
  assert.match(header, /t\.nav\.hallOfFame/)
  assert.match(header, /t\.nav\.download/)
  assert.match(header, /t\.home\.newsTitle/)
  assert.match(header, /t\.home\.videosTitle/)
  assert.match(header, /<LanguageSwitcher/)
  assert.match(publicLayout, /<Header\s*\/>/)
  assert.match(landing, /<Header\s*\/>/)
  assert.match(wiki, /<Header\s*\/>/)
  assert.match(wikiItem, /<Header\s*\/>/)
})
