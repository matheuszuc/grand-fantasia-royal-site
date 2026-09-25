import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import React from 'react'
import ts from 'typescript'
import { withOptionalItem } from '../src/utils/navItems.ts'

import * as rewardScaleNav from '../src/utils/rewardScaleNav.ts'

const { rewardScaleEntryDecision, rewardScaleHref } = rewardScaleNav

const root = new URL('../', import.meta.url)
const read = (path) => readFile(new URL(path, root), 'utf8')
const ready = { isAuthLoading: false, isScaleLoading: false }

test('1. Header sem login aponta Escala para /escala', () => {
  assert.equal(rewardScaleHref({ ...ready, isAuthenticated: false, isEnabled: true }), '/escala')
})

test('2. Header logado com Escala habilitada aponta para /painel/escala', () => {
  assert.equal(rewardScaleHref({ ...ready, isAuthenticated: true, isEnabled: true }), '/painel/escala')
})

test('Header mantem /escala durante carregamento ou com a Escala desabilitada', () => {
  assert.equal(rewardScaleHref({ isAuthenticated: true, isEnabled: true, isAuthLoading: true, isScaleLoading: false }), '/escala')
  assert.equal(rewardScaleHref({ isAuthenticated: true, isEnabled: true, isAuthLoading: false, isScaleLoading: true }), '/escala')
  assert.equal(rewardScaleHref({ ...ready, isAuthenticated: true, isEnabled: false }), '/escala')
})

test('Header usa o helper com auth e flag da Escala', async () => {
  const header = await read('src/components/layout/Header.tsx')
  assert.match(header, /useAuth\(\)/)
  assert.match(header, /useRewardScale\(\)/)
  assert.match(header, /label: 'Escala', to: rewardScaleHref\(/)
  assert.doesNotMatch(header, /label: 'Escala', to: '\/escala'/)
})

test('3. /escala sem login mostra UnderConstruction', async () => {
  assert.equal(rewardScaleEntryDecision({ ...ready, isAuthenticated: false, isEnabled: true }), 'public')
  const routes = await read('src/routes/AppRoutes.tsx')
  assert.match(routes, /path="\/escala" element=\{<RewardScaleEntryRoute><UnderConstruction \/><\/RewardScaleEntryRoute>\}/)
})

test('4. /escala logado com Escala habilitada redireciona para /painel/escala', async () => {
  assert.equal(rewardScaleEntryDecision({ ...ready, isAuthenticated: true, isEnabled: true }), 'redirect')
  assert.equal(rewardScaleEntryDecision({ ...ready, isAuthenticated: true, isEnabled: false }), 'public')
  assert.equal(rewardScaleEntryDecision({ isAuthenticated: false, isEnabled: true, isAuthLoading: true, isScaleLoading: false }), 'loading')
  const entry = await read('src/routes/RewardScaleEntryRoute.tsx')
  assert.match(entry, /<Navigate to=\{PRIVATE_REWARD_SCALE_PATH\} replace \/>/)
  assert.doesNotMatch(entry, /UserRewardScale/, '/escala nunca renderiza a Escala privada diretamente')
})

test('5 e 6. rotas privadas da Escala seguem com ProtectedRoute e RewardScaleRoute', async () => {
  const routes = await read('src/routes/AppRoutes.tsx')
  for (const path of ['/painel/escala', '/painel/recompensas', '/dashboard/rewards']) {
    assert.match(routes, new RegExp(`path="${path}" element=\{<ProtectedRoute><RewardScaleRoute><UserRewardScale /></RewardScaleRoute></ProtectedRoute>\}`))
  }
  assert.equal(routes.match(/<UserRewardScale \/>/g)?.length, 3)
  const guard = await read('src/routes/RewardScaleRoute.tsx')
  assert.match(guard, /if \(!isEnabled\) \{\s*return <NotFound \/>/)
})

async function renderHeader(auth, scale) {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const source = await read('src/components/layout/Header.tsx')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
  const exports = {}
  const dependencies = {
    '../../contexts/WikiPublicContext': { useWikiPublic: () => ({ isEnabled: true }) },
    '../../contexts/AuthContext': { useAuth: () => auth },
    '../../contexts/RewardScaleContext': { useRewardScale: () => scale },
    '../../utils/navItems': { withOptionalItem },
    '../../utils/rewardScaleNav': rewardScaleNav,
    'react-router-dom': { NavLink: ({ to, children }) => React.createElement('a', { href: to }, children) },
    '../../i18n': { useTranslation: () => ({ t: { nav: { hallOfFame: 'Hall', download: 'Download' }, home: { newsTitle: 'News', videosTitle: 'Videos' } } }) },
    '../LanguageSwitcher': { __esModule: true, default: () => null },
  }
  new Function('require', 'exports', 'React', js)((id) => dependencies[id], exports, React)
  return renderToStaticMarkup(React.createElement(exports.default))
}

test('Header renderizado: anonimo -> /escala, logado com Escala -> /painel/escala', async () => {
  const anon = await renderHeader({ isAuthenticated: false, isLoading: false }, { isEnabled: true, isLoading: false })
  assert.match(anon, /href="\/escala">Escala</)
  const logged = await renderHeader({ isAuthenticated: true, isLoading: false }, { isEnabled: true, isLoading: false })
  assert.match(logged, /href="\/painel\/escala">Escala</)
  assert.match(logged, /href="\/loja"/, 'outros links permanecem')
  const disabled = await renderHeader({ isAuthenticated: true, isLoading: false }, { isEnabled: false, isLoading: false })
  assert.match(disabled, /href="\/escala">Escala</)
})
