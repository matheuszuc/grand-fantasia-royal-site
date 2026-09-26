import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [appRoutes, operatorRoute, publicOnlyRoute, protectedRoute, adminRoute, login, adminLayout, page, redirects, apiRoutes] = await Promise.all([
  read('src/routes/AppRoutes.tsx'),
  read('src/routes/RewardOperatorRoute.tsx'),
  read('src/routes/PublicOnlyRoute.tsx'),
  read('src/routes/ProtectedRoute.tsx'),
  read('src/routes/AdminRoute.tsx'),
  read('src/pages/Login.tsx'),
  read('src/layouts/AdminLayout.tsx'),
  read('src/pages/AdminManualRewardPurchase.tsx'),
  read('public/_redirects'),
  read('backend/src/modules/rewards/manual-reward-purchase.routes.ts'),
])

function render(source, dependencies, children = 'RECARGA') {
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
  const exports = {}
  new Function('require', 'exports', 'React', js)((id) => dependencies[id], exports, React)
  return renderToStaticMarkup(React.createElement(exports.default, { children }))
}

function renderWithNavigation(source, auth, location = { pathname: '/operador/recarga-manual' }) {
  let navigation
  const markup = render(source, {
    'react-router-dom': {
      useLocation: () => location,
      Navigate: (props) => { navigation = props; return null },
    },
    '../contexts/AuthContext': { useAuth: () => auth },
    '../i18n': { useTranslation: () => ({ t: { panel: { validating: 'Validando' } } }) },
  })
  return { markup, navigation }
}

test('rota do operador e fallback SPA atendem acesso direto sem ocupar /admin', () => {
  assert.match(appRoutes, /path="\/operador\/recarga-manual" element=\{<RewardOperatorRoute><AdminManualRewardPurchase \/><\/RewardOperatorRoute>\}/)
  assert.match(redirects, /^\/\* \/index\.html 200/m)
  assert.doesNotMatch(appRoutes, /path="\/admin\/recarga-manual"/)
  assert.match(adminLayout, /to: '\/operador\/recarga-manual'/)
  assert.doesNotMatch(page, /Voltar ao painel admin|to=["']\/admin["']/)
})

test('ADMIN e REWARD_OPERATOR entram; USER e anonimo nao entram', () => {
  for (const role of ['ADMIN', 'REWARD_OPERATOR']) {
    const result = renderWithNavigation(operatorRoute, { user: { role }, isLoading: false })
    assert.equal(result.markup, 'RECARGA')
    assert.equal(result.navigation, undefined)
  }
  const common = renderWithNavigation(operatorRoute, { user: { role: 'USER' }, isLoading: false })
  assert.equal(common.navigation.to, '/painel')
  const location = { pathname: '/operador/recarga-manual' }
  const anonymous = renderWithNavigation(operatorRoute, { user: null, isLoading: false }, location)
  assert.equal(anonymous.navigation.to, '/login')
  assert.equal(anonymous.navigation.state.from, location)
})

test('login e rotas comuns encaminham operador para a recarga; admin permanece protegido', () => {
  assert.match(login, /role === 'REWARD_OPERATOR' \? '\/operador\/recarga-manual' : '\/painel'/)
  assert.match(login, /from\?\.pathname/)
  const publicResult = renderWithNavigation(publicOnlyRoute, {
    isAuthenticated: true, isLoading: false, user: { role: 'REWARD_OPERATOR' },
  })
  assert.equal(publicResult.navigation.to, '/operador/recarga-manual')
  const panelResult = renderWithNavigation(protectedRoute, {
    isAuthenticated: true, isLoading: false, user: { role: 'REWARD_OPERATOR' },
  })
  assert.equal(panelResult.navigation.to, '/operador/recarga-manual')
  assert.match(appRoutes, /path="\/admin(?:\/users|\/orders)?" element=\{<AdminRoute>/)
  assert.match(adminRoute, /adminApi\.me\(\)/)
  assert.doesNotMatch(adminRoute, /REWARD_OPERATOR/)
})

test('nenhuma referencia frontend usa a rota antiga; API administrativa permanece', async () => {
  async function sources(directory) {
    const entries = await readdir(new URL(`../${directory}/`, import.meta.url), { withFileTypes: true })
    const nested = await Promise.all(entries.map(async (entry) => {
      const path = `${directory}/${entry.name}`
      return entry.isDirectory() ? sources(path) : /\.(tsx?|jsx?)$/.test(entry.name) ? [path] : []
    }))
    return nested.flat()
  }
  for (const path of await sources('src')) assert.doesNotMatch(await read(path), /\/admin\/recarga-manual/, path)
  assert.match(apiRoutes, /app\.post\("\/", \{ preHandler: write \}, postPurchase\)/)
  assert.match(page, /apiRequest<PurchaseResult>\('\/admin\/manual-reward-purchase'/)
})
