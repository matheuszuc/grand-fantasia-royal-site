import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const invitationsPage = await readFile(new URL('../src/pages/UserInvitations.tsx', import.meta.url), 'utf8')
const storePage = await readFile(new URL('../src/pages/UserStore.tsx', import.meta.url), 'utf8')

test('pagina Convites oculta somente o subtitulo do cabecalho do painel', () => {
  assert.match(invitationsPage, /<AuthenticatedLayout title="Convites" subtitle="">/)
  assert.doesNotMatch(invitationsPage, /Compartilhe um código opaco e acompanhe a validação com a administração\./)
})

test('Loja autenticada oculta o subtitulo sem alterar a apresentacao publica', () => {
  assert.match(storePage, /return <AuthenticatedLayout subtitle="">{content}<\/AuthenticatedLayout>/)
  assert.match(storePage, /!isPanelRoute &&[\s\S]*<p>{t\.store\.subtitle}<\/p>/)
})
