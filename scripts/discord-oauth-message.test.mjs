import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import test from 'node:test'

const api = await readFile(new URL('../src/features/integrations/discordIntegrationApi.ts', import.meta.url), 'utf8')
const pages = await Promise.all([
  'UserIntegrations.tsx',
  'UserDailyLogin.tsx',
  'UserBattlePass.tsx',
].map((file) => readFile(new URL(`../src/pages/${file}`, import.meta.url), 'utf8')))
const locales = await Promise.all(
  ['pt-BR.ts', 'en-US.ts', 'es.ts', 'fr.ts'].map((file) =>
    readFile(new URL(`../src/i18n/locales/${file}`, import.meta.url), 'utf8'),
  ),
)

test('Discord ja vinculado usa mensagem especifica e outros erros permanecem genericos', () => {
  assert.match(api, /result === 'DISCORD_ALREADY_LINKED'/)
  assert.match(api, /return messages\.discordAlreadyLinked/)
  assert.match(api, /return messages\.connectError/)
  for (const page of pages) assert.match(page, /getDiscordConnectionResultMessage/)
  for (const locale of locales) assert.match(locale, /discordAlreadyLinked:/)
})
