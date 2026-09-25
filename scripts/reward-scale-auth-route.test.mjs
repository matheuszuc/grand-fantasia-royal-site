import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const appRoutes = await readFile(new URL('../src/routes/AppRoutes.tsx', import.meta.url), 'utf8')
const underConstruction = await readFile(new URL('../src/pages/UnderConstruction.tsx', import.meta.url), 'utf8')
const login = await readFile(new URL('../src/pages/Login.tsx', import.meta.url), 'utf8')
const rewardScaleRoute = await readFile(new URL('../src/routes/RewardScaleRoute.tsx', import.meta.url), 'utf8')

test('rota publica da Escala informa que a funcionalidade esta em beta', () => {
  assert.match(appRoutes, /const UnderConstruction = lazy\(\(\) => import\('\.\.\/pages\/UnderConstruction'\)\)/)
  assert.match(appRoutes, /path="\/escala" element={<RewardScaleEntryRoute><UnderConstruction \/><\/RewardScaleEntryRoute>}/)
  assert.match(underConstruction, /TODO: substituir pela implementacao real/)
  assert.match(underConstruction, /t\.underConstruction/)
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
