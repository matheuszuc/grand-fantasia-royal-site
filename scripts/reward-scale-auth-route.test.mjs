import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'
import React from 'react'
import ts from 'typescript'
import { withOptionalItem } from '../src/utils/navItems.ts'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [appRoutes, header, login, protectedRoute, rewardScaleRoute] = await Promise.all([
  read('src/routes/AppRoutes.tsx'),
  read('src/components/layout/Header.tsx'),
  read('src/pages/Login.tsx'),
  read('src/routes/ProtectedRoute.tsx'),
  read('src/routes/RewardScaleRoute.tsx'),
])

// Transpiles a component and renders it with mocked module dependencies.
async function render(source, dependencies, props = {}) {
  const { renderToStaticMarkup } = await import('react-dom/server')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
  const exports = {}
  new Function('require', 'exports', 'React', js)((id) => dependencies[id], exports, React)
  return renderToStaticMarkup(React.createElement(exports.default, props))
}

const i18n = { useTranslation: () => ({ t: { nav: { hallOfFame: 'Hall', download: 'Download' }, home: { newsTitle: 'News', videosTitle: 'Videos' }, panel: { validating: 'Validando' } } }) }

test('Header aponta Escala para /painel/escala, com ou sem login', async () => {
  // O Header nao depende mais da sessao: o mesmo link serve anonimos e logados,
  // e o ProtectedRoute decide entre /login e a Escala.
  assert.doesNotMatch(header, /useAuth|useRewardScale/)
  const html = await render(header, {
    '../../contexts/WikiPublicContext': { useWikiPublic: () => ({ isEnabled: true }) },
    '../../utils/navItems': { withOptionalItem },
    'react-router-dom': { NavLink: ({ to, children }) => React.createElement('a', { href: to }, children) },
    '../../i18n': i18n,
    '../LanguageSwitcher': { __esModule: true, default: () => null },
  })
  assert.match(html, /href="\/painel\/escala">Escala</)
  assert.doesNotMatch(html, /href="\/escala"/)
  assert.match(html, /href="\/loja"/)
})

test('/escala redireciona para /painel/escala e nao usa mais UnderConstruction', () => {
  assert.match(appRoutes, /<Route path="\/escala" element={<Navigate replace to="\/painel\/escala" \/>} \/>/)
  assert.doesNotMatch(appRoutes, /UnderConstruction/)
})

test('rotas reais da Escala seguem com ProtectedRoute e RewardScaleRoute', () => {
  for (const path of ['/painel/escala', '/painel/recompensas', '/dashboard/rewards']) {
    assert.match(appRoutes, new RegExp(`path="${path}" element=\{<ProtectedRoute><RewardScaleRoute><UserRewardScale /></RewardScaleRoute></ProtectedRoute>\}`))
  }
})

test('anonimo em /painel/escala vai para /login com state.from', async () => {
  const location = { pathname: '/painel/escala' }
  let navigateProps
  const dependencies = (isAuthenticated) => ({
    'react-router-dom': {
      useLocation: () => location,
      Navigate: (props) => { navigateProps = props; return null },
    },
    '../contexts/AuthContext': { useAuth: () => ({ isAuthenticated, isLoading: false }) },
    '../i18n': i18n,
  })
  await render(protectedRoute, dependencies(false), { children: 'ESCALA' })
  assert.equal(navigateProps.to, '/login')
  assert.equal(navigateProps.replace, true)
  assert.equal(navigateProps.state.from, location)

  navigateProps = undefined
  assert.equal(await render(protectedRoute, dependencies(true), { children: 'ESCALA' }), 'ESCALA')
  assert.equal(navigateProps, undefined)
})

test('login retorna o usuario para a rota original', () => {
  assert.match(login, /location\.state as LoginLocationState/)
  assert.match(login, /from\?\.pathname/)
  assert.match(login, /navigate\(getRedirectTarget\(outcome\.user\.role\), { replace: true }\)/)
  assert.match(login, /navigate\(getRedirectTarget\(loggedUser\.role\), { replace: true }\)/)
})

test('RewardScaleRoute continua bloqueando com a flag desligada', async () => {
  const dependencies = (isEnabled) => ({
    '../pages/NotFound': { __esModule: true, default: () => React.createElement('p', null, 'NOT_FOUND') },
    '../contexts/RewardScaleContext': { useRewardScale: () => ({ isEnabled, isLoading: false }) },
    '../i18n': i18n,
  })
  assert.equal(await render(rewardScaleRoute, dependencies(false), { children: 'ESCALA' }), '<p>NOT_FOUND</p>')
  assert.equal(await render(rewardScaleRoute, dependencies(true), { children: 'ESCALA' }), 'ESCALA')
})
