import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'

const layoutSource = readFileSync(new URL('../src/layouts/AuthenticatedLayout.tsx', import.meta.url), 'utf8')
const landingSource = readFileSync(new URL('../src/pages/LandingPage.tsx', import.meta.url), 'utf8')
const iconSource = readFileSync(new URL('../src/components/icons/RoyalIcon.tsx', import.meta.url), 'utf8')

test('menu do jogador aponta Noticias para a secao publica sem duplicar a pagina', () => {
  const invitations = layoutSource.indexOf("to: '/painel/convites'")
  const news = layoutSource.indexOf("to: '/#noticias'")
  const wiki = layoutSource.indexOf("to: '/wiki'")

  assert.ok(invitations >= 0)
  assert.ok(news > invitations)
  assert.ok(wiki > news)
  assert.match(layoutSource, /label: t\.panel\.nav\.news, to: '\/#noticias', icon: 'news'/)
  assert.match(landingSource, /getElementById\(location\.hash\.slice\(1\)\)/)
  assert.match(iconSource, /news: 'bx-news'/)
})
