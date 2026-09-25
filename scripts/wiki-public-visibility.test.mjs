import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import ts from 'typescript'
import React from 'react'
import { withOptionalItem } from '../src/utils/navItems.ts'
const read = (p) => readFileSync(new URL('../' + p, import.meta.url), 'utf8')
const route = read('src/routes/WikiPublicRoute.tsx')
function renderGuard(state) {
  const js = ts.transpileModule(route, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
  const exports = {}
  const dependencies = {
    'react-router-dom': { Navigate: 'Navigate' },
    '../contexts/WikiPublicContext': { useWikiPublic: () => state },
    '../components/ui': { Loading: 'Loading' },
  }
  new Function('require', 'exports', 'React', js)((id) => dependencies[id], exports, React)
  return exports.default({ children: 'wiki-content' })
}
test('Wiki route redirects when disabled, waits for status and restores content when enabled', () => {
  assert.equal(renderGuard({ isEnabled: false, isLoading: true }).type, 'Loading')
  const hidden = renderGuard({ isEnabled: false, isLoading: false })
  assert.equal(hidden.type, 'Navigate')
  assert.equal(hidden.props.to, '/')
  assert.equal(hidden.props.replace, true)
  assert.equal(renderGuard({ isEnabled: true, isLoading: false }), 'wiki-content')
})
test('all Wiki routes and navigation entries use the runtime visibility flag, default closed', () => {
  const routes = read('src/routes/AppRoutes.tsx')
  for (const path of ['/wiki', '/wiki/:id', '/codex']) assert.ok(routes.includes(`path="${path}" element={<WikiPublicRoute>`))
  for (const [file, flag] of [['src/components/layout/Header.tsx', 'isEnabled'], ['src/layouts/AuthenticatedLayout.tsx', 'isWikiPublicEnabled']]) {
    assert.match(read(file), new RegExp(`withOptionalItem\\(${flag}, \\{ label: .*to: '/wiki'`))
  }
  assert.deepEqual(withOptionalItem(false, { to: '/wiki' }), [])
  assert.deepEqual(withOptionalItem(true, { to: '/wiki' }), [{ to: '/wiki' }])
  assert.match(read('src/contexts/WikiPublicContext.tsx'), /useState\(false\)/)
  assert.match(read('src/contexts/WikiPublicContext.tsx'), /\/api\/codex\/status/)
  assert.match(read('backend/src/config/env.ts'), /WIKI_PUBLIC_ENABLED: booleanStringSchema.default\(false\)/)
})

test('shared Header renders no Wiki link when disabled and restores it when enabled', async () => {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const source = read('src/components/layout/Header.tsx')
  for (const enabled of [false, true]) {
    const exports = {}
    const dependencies = {
      '../../contexts/WikiPublicContext': { useWikiPublic: () => ({ isEnabled: enabled }) },
      '../../utils/navItems': { withOptionalItem },
      '../../contexts/AuthContext': { useAuth: () => ({ isAuthenticated: false, isLoading: false }) },
      '../../contexts/RewardScaleContext': { useRewardScale: () => ({ isEnabled: true, isLoading: false }) },
      '../../utils/rewardScaleNav': { rewardScaleHref: () => '/escala' },
      'react-router-dom': { NavLink: ({ to, children }) => React.createElement('a', { href: to }, children) },
      '../../i18n': { useTranslation: () => ({ t: { nav: { hallOfFame: 'Hall', download: 'Download' }, home: { newsTitle: 'News', videosTitle: 'Videos' } } }) },
      '../LanguageSwitcher': { __esModule: true, default: () => null },
    }
    const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
    new Function('require', 'exports', 'React', js)((id) => dependencies[id], exports, React)
    const html = renderToStaticMarkup(React.createElement(exports.default))
    assert.equal(html.includes('href="/wiki"'), enabled)
    assert.equal(html.includes('Wiki Royal'), enabled)
    assert.ok(html.includes('href="/download"'))
  }
})

