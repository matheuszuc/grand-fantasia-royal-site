import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const appRoutes = await readFile(new URL('../src/routes/AppRoutes.tsx', import.meta.url), 'utf8')
const protectedRoute = await readFile(new URL('../src/routes/ProtectedRoute.tsx', import.meta.url), 'utf8')
const login = await readFile(new URL('../src/pages/Login.tsx', import.meta.url), 'utf8')
const rewardScaleRoute = await readFile(new URL('../src/routes/RewardScaleRoute.tsx', import.meta.url), 'utf8')

test('rota publica da Escala autentica antes de avaliar a flag da feature', () => {
  assert.match(
    appRoutes,
    /path="\/escala" element={<ProtectedRoute><RewardScaleRoute><UserRewardScale \/><\/RewardScaleRoute><\/ProtectedRoute>}/,
  )
  assert.match(protectedRoute, /state={{ from: location }} to="\/login"/)
})

test('login retorna o usuario para a Escala solicitada', () => {
  assert.match(login, /location\.state as LoginLocationState/)
  assert.match(login, /from\?\.pathname/)
  assert.match(login, /navigate\(getRedirectTarget\(\), { replace: true }\)/)
})

test('usuario autenticado preserva o bloqueio existente quando a Escala esta desativada', () => {
  assert.match(rewardScaleRoute, /if \(!isEnabled\)/)
  assert.match(rewardScaleRoute, /return <NotFound \/>/)
})
