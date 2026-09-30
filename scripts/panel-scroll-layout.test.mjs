import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')
const rule = (css, selector) => {
  const start = css.indexOf(`${selector} {`)
  assert.notEqual(start, -1, `${selector} not found`)
  return css.slice(start, css.indexOf('}', start))
}

async function sourceFiles(dir) {
  const entries = await readdir(new URL(dir, root), { withFileTypes: true })
  const files = await Promise.all(entries.map((entry) => {
    const path = `${dir}/${entry.name}`
    return entry.isDirectory() ? sourceFiles(path) : /\.(css|tsx?)$/.test(entry.name) ? [path] : []
  }))
  return files.flat()
}

test('no stylesheet or component permanently locks html/body scroll', async () => {
  for (const path of await sourceFiles('src')) {
    const source = await read(path)
    assert.doesNotMatch(source, /(^|[\s,}])(html|body)(\s*,\s*[^{]+)?\s*\{[^}]*overflow(-y)?\s*:\s*hidden/m, path)
    assert.doesNotMatch(source, /document\.(body|documentElement)\.style\.overflow/, path)
  }
})

test('player panel sidebar scrolls on its own so "Sair" stays reachable', async () => {
  const css = await read('src/components/dashboard/DashboardLayout.module.css')
  const sidebar = rule(css, '.sidebar')
  assert.match(sidebar, /position: fixed/)
  assert.match(sidebar, /overflow-y: auto/)
  for (const selector of ['.shell', '.content']) {
    const block = rule(css, selector)
    assert.doesNotMatch(block, /(^|\s)height:/, `${selector} must use min-height`)
    assert.match(block, /min-height: 100vh;\s*min-height: 100dvh;/, `${selector} needs a 100vh fallback`)
  }
})

test('admin shell releases its fixed height when the layout stacks (<=900px)', async () => {
  const css = await read('src/styles/globals.css')
  assert.match(css, /@media \(max-width: 900px\) \{\s*\.gfr-app-shell\.panel-shell \{ height: auto;[^}]*overflow: visible; \}/)
})
