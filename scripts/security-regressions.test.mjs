import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join } from 'node:path'
import test from 'node:test'

import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'

function listSourceFiles(directory) {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name)
    return entry.isDirectory() ? listSourceFiles(path) : [path]
  })
}

test('React escapa conteudo malicioso renderizado como texto', () => {
  const payload = '<img src=x onerror="alert(1)"><script>alert(2)</script>'
  const markup = renderToStaticMarkup(React.createElement('span', null, payload))

  assert.equal(markup.includes('<img'), false)
  assert.equal(markup.includes('<script>'), false)
  assert.match(markup, /&lt;img/)
  assert.match(markup, /&lt;script&gt;/)
})

test('frontend nao reintroduz sinks de HTML sem sanitizacao', () => {
  const source = listSourceFiles(join(process.cwd(), 'src'))
    .filter((path) => /\.(ts|tsx)$/.test(path))
    .map((path) => readFileSync(path, 'utf8'))
    .join('\n')

  assert.doesNotMatch(source, /dangerouslySetInnerHTML/)
  assert.doesNotMatch(source, /\.innerHTML\s*=/)
  assert.doesNotMatch(source, /\bsrcDoc\s*=/)
  assert.doesNotMatch(source, /\beval\s*\(/)
})
