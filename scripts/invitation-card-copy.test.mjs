import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const invitationsPage = await readFile(new URL('../src/pages/UserInvitations.tsx', import.meta.url), 'utf8')

test('card de convite mantem somente kicker titulo e acao principal antes do link', () => {
  assert.match(invitationsPage, /Seu link exclusivo/)
  assert.match(invitationsPage, /Convide novos jogadores/)
  assert.match(invitationsPage, /Gerar meu link/)
  assert.doesNotMatch(invitationsPage, /O link não revela seu usuário e não entrega recompensas automaticamente\./)
})
