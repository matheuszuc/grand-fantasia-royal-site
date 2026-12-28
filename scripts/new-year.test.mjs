import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import { JSDOM } from 'jsdom'
import React, { act, createElement as h } from 'react'
import { createRoot } from 'react-dom/client'
import ts from 'typescript'
import * as season from '../src/config/season.ts'

function loadComponent(name, dependencies) {
  const source = readFileSync(new URL('../src/components/seasonal/' + name + '.tsx', import.meta.url), 'utf8')
  const js = ts.transpileModule(source, {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React, target: ts.ScriptTarget.ES2022 },
  }).outputText
  const exports = {}
  new Function('require', 'exports', 'React', js)(id => dependencies[id], exports, React)
  return exports
}

test('a virada mantém a página aberta, remove Natal e conserva a aparência ao remontar', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.test/' })
  const { window } = dom
  Object.assign(globalThis, { window, document: window.document, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(document.querySelector('#root'))
  t.after(() => {
    act(() => root.unmount())
    window.close()
    for (const key of ['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT']) delete globalThis[key]
  })

  let now = season.NEW_YEAR_START - 100
  t.mock.method(Date, 'now', () => now)
  let tick
  let calls = 0
  t.mock.method(window, 'setTimeout', (fn, delay) => {
    calls += 1
    if (calls === 1) {
      assert.equal(delay, 100)
      tick = fn
    }
    return calls
  })
  const { SeasonProvider, useSeason, AppearanceButton } = loadComponent('SeasonProvider', {
    react: React, '../../config/season': season,
  })
  function Page() {
    const current = useSeason()
    return h('div', null, h('input'), current === 'christmas' ? 'Natal' : h(AppearanceButton, { darkLabel: 'Escuro', lightLabel: 'Claro' }))
  }
  const render = () => act(() => root.render(h(SeasonProvider, null, h(Page))))
  const data = document.documentElement.dataset
  render()
  assert.equal(data.season, 'christmas')
  assert.equal(document.querySelector('button'), null)
  document.querySelector('input').value = 'em edição'
  now += 100
  act(() => tick())
  assert.equal(data.season, 'new-year')
  assert.equal(document.querySelector('input').value, 'em edição')
  assert.equal(data.appearance, 'light')
  act(() => document.querySelector('button').click())
  assert.equal(data.appearance, 'dark')
  act(() => root.render(null))
  render()
  assert.equal(data.appearance, 'dark')
  assert.equal(document.querySelector('button').title, 'Claro')
  act(() => document.querySelector('button').click())
  assert.equal(data.appearance, 'light')
})

test('o novo menu respeita a visibilidade da Wiki e mantém os destinos autenticados', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const link = ({ to, children }) => h('a', { href: to }, children)
  for (const enabled of [true, false]) {
    for (const component of ['NewYearHeader', 'Royal2027Header']) {
      const { default: Header } = loadComponent(component, {
        '../../contexts/RewardScaleContext': { useRewardScale: () => ({ isEnabled: true, isLoading: false }) },
        react: React,
        'react-router-dom': { NavLink: link, Link: link, useLocation: () => ({ hash: '', pathname: '/' }) },
        '../../contexts/AuthContext': { useAuth: () => ({ isAuthenticated: enabled }) },
        '../../contexts/WikiPublicContext': { useWikiPublic: () => ({ isEnabled: enabled }) },
        '../../i18n': { useTranslation: () => ({ t: { season: { newYear: {} }, panel: {}, nav: {} } }) },
        '../LanguageSwitcher': { __esModule: true, default: () => null },
        './SeasonProvider': { AppearanceButton: () => null },
      })
      const html = renderToStaticMarkup(h(Header))
      assert.equal(html.includes('href="/wiki"'), enabled)
      assert.ok(html.includes('href="/painel/escala"'))
      assert.ok(html.includes(enabled ? 'href="/painel"' : 'href="/login"'))
    }
  }
})

test('a virada de 01/01/2027 muda automaticamente de new-year para royal-2027', async t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.test/' })
  const { window } = dom
  Object.assign(globalThis, { window, document: window.document, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(document.querySelector('#root'))
  t.after(() => {
    act(() => root.unmount())
    window.close()
    for (const key of ['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT']) delete globalThis[key]
  })

  let now = Date.parse('2027-01-01T02:59:59.900Z')
  t.mock.method(Date, 'now', () => now)
  let tick
  let calls = 0
  t.mock.method(window, 'setTimeout', (fn, delay) => {
    calls += 1
    if (calls === 1) {
      assert.equal(delay, 100)
      tick = fn
    }
    return calls
  })
  const { SeasonProvider, useSeason } = loadComponent('SeasonProvider', {
    react: React, '../../config/season': season,
  })
  function Page() {
    return h('div', null, h('input'), useSeason())
  }
  act(() => root.render(h(SeasonProvider, null, h(Page))))
  assert.equal(document.documentElement.dataset.season, 'new-year')
  document.querySelector('input').value = 'em edição'
  now += 100
  act(() => tick())
  assert.equal(document.querySelector('input').value, 'em edição')
  assert.equal(document.documentElement.dataset.season, 'royal-2027')
  assert.equal(document.documentElement.dataset.appearance, 'dark')
})

test('aba suspensa no Natal retoma diretamente no Royal à meia-noite de Brasília', t => {
  const dom = new JSDOM('<div id="root"></div>', { url: 'https://example.test/?preview=christmas' })
  const { window } = dom
  Object.assign(globalThis, { window, document: window.document, localStorage: window.localStorage, IS_REACT_ACT_ENVIRONMENT: true })
  const root = createRoot(document.querySelector('#root'))
  t.after(() => {
    act(() => root.unmount())
    window.close()
    for (const key of ['window', 'document', 'localStorage', 'IS_REACT_ACT_ENVIRONMENT']) delete globalThis[key]
  })
  let now = Date.parse('2026-12-25T12:00:00-03:00')
  t.mock.method(Date, 'now', () => now)
  const { SeasonProvider, useSeason } = loadComponent('SeasonProvider', {
    react: React, '../../config/season': season,
  })
  const seen = []
  function Page() {
    seen.push(useSeason())
    return null
  }
  act(() => root.render(h(SeasonProvider, null, h(Page))))
  now = Date.parse('2027-01-01T00:00:00-03:00')
  act(() => document.dispatchEvent(new window.Event('visibilitychange')))
  assert.deepEqual(seen, ['christmas', 'royal-2027'])
})
