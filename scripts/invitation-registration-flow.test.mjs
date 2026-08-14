import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const registerPage = await readFile(new URL('../src/pages/Register.tsx', import.meta.url), 'utf8')
const authApi = await readFile(new URL('../src/features/auth/services/authApi.ts', import.meta.url), 'utf8')
const schema = await readFile(new URL('../backend/prisma/schema.prisma', import.meta.url), 'utf8')

test('cadastro captura ?convite e envia o codigo ao backend', () => {
  assert.match(registerPage, /searchParams\.get\('convite'\)/)
  assert.match(authApi, /invitationCode: payload\.invitationCode/)
})

test('banco garante codigo unico por convidador e um unico vinculo por convidado', () => {
  assert.match(schema, /inviterUserId String\s+@unique/)
  assert.match(schema, /code\s+String\s+@unique/)
  assert.match(schema, /invitedUserId\s+String\s+@unique/)
})
