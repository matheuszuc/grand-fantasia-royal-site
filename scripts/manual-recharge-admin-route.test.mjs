import assert from 'node:assert/strict'
import { readFile, readdir } from 'node:fs/promises'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'

const read = (path) => readFile(new URL(`../${path}`, import.meta.url), 'utf8')
const [appRoutes, adminRoute, publicOnlyRoute, login, adminLayout, page, redirects, apiRoutes] = await Promise.all([
  read('src/routes/AppRoutes.tsx'), read('src/routes/AdminRoute.tsx'),
  read('src/routes/PublicOnlyRoute.tsx'), read('src/pages/Login.tsx'),
  read('src/layouts/AdminLayout.tsx'), read('src/pages/AdminManualRewardPurchase.tsx'),
  read('public/_redirects'), read('backend/src/modules/rewards/manual-reward-purchase.routes.ts'),
])

test('recarga manual usa AdminRoute, menu Admin e fallback SPA para acesso direto', () => {
  assert.match(appRoutes, /path="\/gestao\/recarga-manual" element=\{<AdminRoute><AdminManualRewardPurchase \/><\/AdminRoute>\}/)
  assert.match(adminLayout, /to: '\/gestao\/recarga-manual'/)
  assert.match(redirects, /^\/\* \/index\.html 200/m)
  assert.match(adminRoute, /adminApi\.me\(\)/)
  assert.match(adminRoute, /state=\{\{ from: location \}\} to="\/login"/)
  assert.match(login, /from\?\.pathname/)
  assert.doesNotMatch(page, /Voltar ao painel admin/)
})

test('login publico segue para o painel comum sem redirect por papel', () => {
  let navigation
  const js = ts.transpileModule(publicOnlyRoute, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
  const exports = {}
  new Function('require', 'exports', 'React', js)((id) => ({
    'react-router-dom': { Navigate: (props) => { navigation = props; return null } },
    '../contexts/AuthContext': { useAuth: () => ({ isAuthenticated: true, isLoading: false }) },
  })[id], exports, React)
  renderToStaticMarkup(React.createElement(exports.default, { children: 'LOGIN' }))
  assert.equal(navigation.to, '/painel')
  assert.doesNotMatch(login, /role ===/)
})

test('API continua no namespace admin e nao restam rotas nem infraestrutura do operador', async () => {
  async function files(directory) {
    const entries = await readdir(new URL(`../${directory}/`, import.meta.url), { withFileTypes: true })
    const nested = await Promise.all(entries.map(async (entry) => {
      const path = `${directory}/${entry.name}`
      return entry.isDirectory() ? files(path) : [path]
    }))
    return nested.flat()
  }
  const forbidden = [new RegExp(['REWARD', 'OPERATOR'].join('_')), new RegExp('/' + 'operador/recarga-manual')]
  for (const directory of ['src', 'backend/src', 'backend/scripts']) {
    for (const path of await files(directory)) {
      if (!/\.(tsx?|jsx?)$/.test(path)) continue
      const source = await read(path)
      for (const pattern of forbidden) assert.doesNotMatch(source, pattern, path)
    }
  }
  assert.match(apiRoutes, /const read = \[requireAllowedOrigin, requireAdmin, adminReadRateLimit\]/)
  assert.match(apiRoutes, /const write = \[requireAllowedOrigin, requireAdmin, adminWriteRateLimit, requireJsonContentType, requireCsrf\]/)
  assert.match(apiRoutes, /assertResetConfirmationCode\(body\.confirmationCode\)/)
  assert.match(page, /apiRequest<PurchaseResult>\('\/admin\/manual-reward-purchase'/)
})

test('recarga manual envia operationId estavel e so o renova apos entrega confirmada', () => {
  assert.match(page, /operationId\.current \?\?= crypto\.randomUUID\(\)/)
  assert.match(page, /operationId: operationId\.current/)
  assert.match(page, /if \(response\.deliveryStatus === 'delivered'\) finishOperation\(\)/)
  assert.equal(page.match(/operationId\.current = null/g)?.length, 1)
  assert.doesNotMatch(page, /dangerouslySetInnerHTML/)
})
