import assert from 'node:assert/strict'
import test from 'node:test'
import { readFile } from 'node:fs/promises'

test('Entregas GF oferece o filtro do Passe e exibe nivel e trilha', async () => {
  const source = await readFile(new URL('../src/pages/AdminGameDeliveries.tsx', import.meta.url), 'utf8')

  assert.match(source, /<option value="battle_pass">\{a\.battlePassOrigin\}<\/option>/)
  assert.match(source, /delivery\.battlePassLevel/)
  assert.match(source, /delivery\.battlePassTrack/)
})

test('Download usa o link central do cliente nas quatro traducoes', async () => {
  const page = await readFile(new URL('../src/pages/Download.tsx', import.meta.url), 'utf8')
  assert.match(page, /downloadMirrors\.map/)
  assert.match(page, /t\.downloadPage\.linkLabel/)
  assert.match(page, /const downloadMirrors = \[gameClientDownloadUrl\]/)
  assert.doesNotMatch(page, /drive\.google\.com/)
  const links = await readFile(new URL('../src/data/siteLinks.ts', import.meta.url), 'utf8')
  assert.match(links, /https:\/\/drive\.google\.com\/file\/d\/1kLXFEMZln4B48xUbZwf8dwxIT3U3PEZk\/view\?usp=sharing/)

  for (const locale of ['pt-BR', 'en-US', 'fr', 'es']) {
    const source = await readFile(new URL(`../src/i18n/locales/${locale}.ts`, import.meta.url), 'utf8')
    assert.match(source, /linkLabel: '(Link|Lien|Enlace)'/)
    assert.doesNotMatch(source, /mirrorLabel:/)
  }
})
