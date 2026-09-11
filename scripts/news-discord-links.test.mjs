import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'
import test from 'node:test'
import React from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import ts from 'typescript'
import { parseMessage } from '../discord-content-bot/src/parser.js'
import { JSDOM } from 'jsdom'

function load(file, dependencies = {}) {
  const source = readFileSync(new URL('../' + file, import.meta.url), 'utf8').replaceAll('import.meta.env', '({})')
  const js = ts.transpileModule(source, { compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.React } }).outputText
  const exports = {}
  new Function('require', 'exports', 'React', js)(id => {
    if (id === 'react') return React
    const dependency = dependencies[id] ?? {}
    return 'default' in dependency ? { __esModule: true, ...dependency } : dependency
  }, exports, React)
  return exports
}

const brand = load('src/config/brand.ts')
const content = load('src/features/discord-content/HomeDiscordContent.tsx', {
  '../../config/brand': brand,
  '../../i18n': {},
  '../../pages/LandingPage.module.css': {},
  './discordContentApi': {},
})

test('texto simples e embed do Discord permanecem texto ao renderizar HTML malicioso', () => {
  const attack = '<img src=x onerror=alert(1)><script>alert(2)</script>'
  for (const embeds of [[], [{ title: attack, description: attack }]]) {
    const item = parseMessage({
      id: '3', guildId: '1', channelId: '2', createdTimestamp: 0,
      content: `${attack}\n${attack}`, embeds,
    }, { contentType: 'news', category: 'anuncio', language: 'pt-BR' })
    const html = renderToStaticMarkup(React.createElement(content.DiscordNewsCard, { item }))
    const dom = new JSDOM(html)
    assert.equal(dom.window.document.querySelector('script, img, [onerror]'), null)
    assert.equal(dom.window.document.querySelector('h3').textContent, item.title)
    assert.equal(dom.window.document.querySelector('p').textContent, attack)
    dom.window.close()
  }
})

test('card de noticia exibe mensagem original, aviso de acesso e convite configurado', () => {
  const originalMessageUrl = 'https://discord.com/channels/1/2/3'
  const html = renderToStaticMarkup(React.createElement(content.DiscordNewsCard, {
    item: {
      id: 'news-1',
      category: 'anuncio',
      title: 'Beta Royal',
      description: 'Uma nova jornada começa agora.',
      imageUrl: null,
      discordMessageUrl: originalMessageUrl,
      publishedAt: '2026-09-10T12:00:00.000Z',
    },
    formattedDate: '10 de setembro de 2026',
    announcementLabel: 'Anúncio',
    eventLabel: 'Evento',
    readDiscordLabel: 'Ler mais no Discord',
    joinDiscordLabel: 'Entrar no Discord',
    membershipNotice: 'É preciso estar no servidor para abrir a mensagem.',
  }))

  assert.match(html, /Ler mais no Discord/)
  assert.match(html, /É preciso estar no servidor para abrir a mensagem\./)
  assert.match(html, /Entrar no Discord/)
  assert.match(html, new RegExp(`href="${originalMessageUrl}"`))
  assert.match(html, new RegExp(`href="${brand.BRAND.discord}"`))
})
