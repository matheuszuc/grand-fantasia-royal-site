import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const officialUrl = 'https://drive.google.com/file/d/1fllgIsZDyg0AnBV2zE2DwaI54eGqiz0l/view?usp=sharing'

test('official game client download link stays centralized and opens the Drive view in a new tab', async () => {
  const [siteLinks, downloadPage] = await Promise.all([
    readFile(new URL('../src/data/siteLinks.ts', import.meta.url), 'utf8'),
    readFile(new URL('../src/pages/Download.tsx', import.meta.url), 'utf8')
  ])
  assert.ok(siteLinks.includes(`gameClientDownloadUrl = '${officialUrl}'`))
  assert.match(downloadPage, /downloadMirrors = \[gameClientDownloadUrl\]/)
  assert.match(downloadPage, /rel="noopener noreferrer" target="_blank"/)
})
